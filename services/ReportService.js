const StudentProfile = require('../models/StudentProfile');
const Result = require('../models/Result');
const Enrollment = require('../models/Enrollment');
const ClassificationService = require('./ClassificationService');

class ReportService {
  async generateTranscriptData(studentUserId) {
    const student = await StudentProfile.findOne({ userId: studentUserId, isDeleted: false })
      .populate('departmentId')
      .populate('userId', 'firstName lastName loginIdentifier email')
      .lean();
    if (!student) throw new Error('Student not found');

    const enrollments = await Enrollment.find({ studentId: student._id }).select('_id').lean();
    const enrollmentIds = enrollments.map(e => e._id);

    const results = await Result.find({
      enrollmentId: { $in: enrollmentIds },
      status: 'Published'
    }).populate({
      path: 'enrollmentId',
      populate: {
        path: 'courseOfferingId',
        populate: [
          { path: 'courseId', select: 'code title creditUnits' },
          { path: 'semesterId', select: 'name' },
          { path: 'sessionId', select: 'name' }
        ]
      }
    }).lean();

    // Group results by session and semester
    const groupedResults = {};
    let overallCreditsAttempted = 0;
    let overallCreditsEarned = 0;
    let overallGradePoints = 0;

    results.forEach(result => {
      const offering = result.enrollmentId && result.enrollmentId.courseOfferingId;
      if (!offering || !offering.courseId || !offering.sessionId || !offering.semesterId) return;

      const sessionName = offering.sessionId.name;
      const semesterName = offering.semesterId.name;
      const key = `${sessionName} - ${semesterName}`;

      if (!groupedResults[key]) {
        groupedResults[key] = {
          sessionName,
          semesterName,
          results: [],
          totalCredits: 0,
          totalGradePoints: 0
        };
      }

      groupedResults[key].results.push(result);
      const credits = Number(offering.courseId.creditUnits) || 0;
      const gp = Number(result.gradePoint) || 0;
      groupedResults[key].totalCredits += credits;
      groupedResults[key].totalGradePoints += gp * credits;

      overallCreditsAttempted += credits;
      overallGradePoints += gp * credits;
      if (result.isPass) {
        overallCreditsEarned += credits;
      }
    });

    // Calculate Semester GPAs
    Object.keys(groupedResults).forEach(key => {
      const group = groupedResults[key];
      group.gpa = group.totalCredits > 0 ? (group.totalGradePoints / group.totalCredits).toFixed(2) : '0.00';
    });

    const cgpa = overallCreditsAttempted > 0
      ? parseFloat((overallGradePoints / overallCreditsAttempted).toFixed(2))
      : Number(student.currentCGPA || 0);
    const creditsEarned = overallCreditsAttempted > 0
      ? overallCreditsEarned
      : Number(student.totalCreditsEarned || 0);
    const classification = await ClassificationService.determineClassification(cgpa);

    return {
      student,
      academicRecord: Object.values(groupedResults),
      cgpa,
      creditsEarned,
      classification
    };
  }
}

module.exports = new ReportService();
