const Assessment = require('../models/Assessment');
const StudentAssessment = require('../models/StudentAssessment');
const Enrollment = require('../models/Enrollment');
const eventBus = require('../utils/eventBus');

class AssessmentService {
  async defineAssessment(courseOfferingId, assessmentTypeId, weight, maximumMarks, dueDate, extra = {}) {
    const numWeight = parseFloat(weight);
    const numMaxMarks = parseFloat(maximumMarks);

    if (Number.isNaN(numWeight) || numWeight <= 0) {
      throw new Error('Assessment weight must be a positive number.');
    }
    if (Number.isNaN(numMaxMarks) || numMaxMarks <= 0) {
      throw new Error('Maximum marks must be greater than zero.');
    }

    const existingAssessments = await Assessment.find({ courseOfferingId });
    const currentTotalWeight = existingAssessments.reduce((sum, a) => sum + (Number(a.weight) || 0), 0);

    if (currentTotalWeight + numWeight > 100) {
      throw new Error(`Total assessment weight cannot exceed 100%. Current total is ${currentTotalWeight}%.`);
    }

    const assessment = new Assessment({
      courseOfferingId,
      assessmentTypeId,
      weight: numWeight,
      maximumMarks: numMaxMarks,
      dueDate: dueDate || undefined,
      ...extra
    });
    await assessment.save();
    eventBus.emit('assessment.created', { assessmentId: assessment._id });
    return assessment;
  }

  async recordScores(assessmentId, scoresData) {
    const assessment = await Assessment.findById(assessmentId);
    if (!assessment) {
      throw new Error('Assessment not found.');
    }
    if (assessment.status !== 'Published') {
      throw new Error('Cannot record scores for a Draft assessment. Publish it first.');
    }
    if (!Array.isArray(scoresData)) {
      throw new Error('Invalid scores data.');
    }

    const enrolledRows = await Enrollment.find({
      courseOfferingId: assessment.courseOfferingId,
      status: 'Enrolled'
    }).select('studentId').lean();
    const enrolledStudentIds = new Set(enrolledRows.map(e => e.studentId.toString()));

    const records = [];
    const validatedEntries = [];

    for (const data of scoresData) {
      if (!data || !data.studentId) continue;

      // Skip blank inputs so lecturers can enter scores incrementally
      if (data.score === '' || data.score === null || data.score === undefined) {
        continue;
      }

      if (!enrolledStudentIds.has(data.studentId.toString())) {
        throw new Error('Cannot record score for a student who is not enrolled in this course offering.');
      }

      const numScore = parseFloat(data.score);
      if (Number.isNaN(numScore)) {
        throw new Error(`Invalid numeric score provided: "${data.score}".`);
      }
      if (numScore < 0 || numScore > assessment.maximumMarks) {
        throw new Error(`Score (${numScore}) must be between 0 and ${assessment.maximumMarks}.`);
      }

      validatedEntries.push({ studentId: data.studentId, score: numScore });
    }

    if (validatedEntries.length === 0) {
      throw new Error('Please enter at least one valid score before saving.');
    }

    for (const entry of validatedEntries) {
      const record = await StudentAssessment.findOneAndUpdate(
        { assessmentId, studentId: entry.studentId },
        { score: entry.score },
        { upsert: true, returnDocument: 'after' }
      );
      records.push(record);
    }

    eventBus.emit('assessment.updated', { assessmentId });
    return records;
  }
}

module.exports = new AssessmentService();
