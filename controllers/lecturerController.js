const DashboardSnapshot = require('../models/DashboardSnapshot');
const AttendanceService = require('../services/AttendanceService');
const AssessmentService = require('../services/AssessmentService');
const ResultService = require('../services/ResultService');
const ResponseHandler = require('../utils/responseHandler');
const CourseOffering = require('../models/CourseOffering');
const LecturerProfile = require('../models/LecturerProfile');
const Assessment = require('../models/Assessment');
const Result = require('../models/Result');
const Enrollment = require('../models/Enrollment');

exports.getDashboard = async (req, res, next) => {
  try {
    const profile = await LecturerProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) return ResponseHandler.error(res, 'Lecturer profile not found', 404);

    const assignedOfferings = await CourseOffering.find({ lecturerId: profile._id, status: { $in: ['Draft', 'Published'] }, isDeleted: { $ne: true } })
      .populate('courseId sessionId')
      .populate({ path: 'semesterId', populate: { path: 'sessionId' } })
      .lean();
    
    const offeringIds = assignedOfferings.map(o => o._id);

    const enrollments = await Enrollment.find({ courseOfferingId: { $in: offeringIds }, status: 'Enrolled' }).lean();
    
    // Calculate total unique students enrolled across all their courses
    const uniqueStudents = new Set(enrollments.map(e => e.studentId.toString()));
    const totalStudents = uniqueStudents.size;

    const pendingAssessments = await Assessment.countDocuments({ courseOfferingId: { $in: offeringIds } });

    const data = {
      activeCourses: assignedOfferings.length,
      totalStudents,
      pendingAssessments,
      assignedOfferings
    };

    if (req.xhr || req.headers.accept.indexOf('json') > -1) {
      return ResponseHandler.success(res, data);
    }
    res.render('lecturer/dashboard', data);
  } catch (err) {
    next(err);
  }
};

exports.getCoursesView = async (req, res, next) => {
  try {
    const profile = await LecturerProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) return ResponseHandler.error(res, 'Lecturer profile not found', 404);

    const assignedOfferings = await CourseOffering.find({ lecturerId: profile._id, status: { $in: ['Draft', 'Published'] }, isDeleted: { $ne: true } })
      .populate({ path: 'courseId', populate: { path: 'departmentId' } })
      .populate('sessionId')
      .populate({ path: 'semesterId', populate: { path: 'sessionId' } })
      .lean();

    res.render('lecturer/courses', { assignedOfferings, profile, success: req.query.success, error: req.query.error });
  } catch (err) {
    next(err);
  }
};
exports.getAttendanceView = async (req, res, next) => {
  try {
    const profile = await LecturerProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) return ResponseHandler.error(res, 'Lecturer profile not found', 404);

    const { courseOfferingId } = req.query;

    // Fetch assigned course offerings
    const assignedOfferings = await CourseOffering.find({ lecturerId: profile._id, status: { $in: ['Draft', 'Published'] }, isDeleted: { $ne: true } })
      .populate('courseId sessionId')
      .populate({ path: 'semesterId', populate: { path: 'sessionId' } })
      .lean();

    let enrolledStudents = [];
    let selectedOffering = null;
    let attendanceSessions = [];

    if (courseOfferingId) {
      selectedOffering = assignedOfferings.find(o => o._id.toString() === courseOfferingId);
      if (selectedOffering) {
        // Fetch enrolled students
        const enrollments = await Enrollment.find({ courseOfferingId, status: 'Enrolled' })
          .populate({ path: 'studentId', populate: { path: 'userId' } })
          .lean();
        
        enrolledStudents = enrollments.map(e => e.studentId);

        // Fetch past attendance sessions for this offering
        const AttendanceSession = require('../models/AttendanceSession');
        attendanceSessions = await AttendanceSession.find({ courseOfferingId }).sort({ week: 1 }).lean();
      }
    }

    res.render('lecturer/attendance', { 
      assignedOfferings, 
      selectedOffering, 
      enrolledStudents,
      attendanceSessions,
      success: req.query.success,
      error: req.query.error
    });
  } catch (err) {
    next(err);
  }
};
exports.postAttendance = async (req, res, next) => {
  try {
    const { courseOfferingId, week, lectureDate, topic, recordsData } = req.body;
    // recordsData is array of { studentId, isPresent }
    
    // Sanitize recordsData to handle hidden input + checkbox array issue (e.g. ['false', 'true'])
    let sanitizedRecordsData = [];
    const rawRecords = Array.isArray(recordsData) ? recordsData : (recordsData ? Object.values(recordsData) : []);
    
    sanitizedRecordsData = rawRecords.map(record => {
      let isPresentVal = record.isPresent;
      if (Array.isArray(isPresentVal)) {
        // If it's an array, it means the checkbox was checked, so it sent both the hidden 'false' and checkbox 'true'.
        isPresentVal = isPresentVal.includes('true') ? 'true' : 'false';
      }
      return {
        studentId: record.studentId,
        isPresent: isPresentVal === 'true' || isPresentVal === true
      };
    });
    
    const lecturerProfile = await LecturerProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!lecturerProfile) return ResponseHandler.error(res, 'Lecturer profile not found', 404);

    const offering = await CourseOffering.findById(courseOfferingId);
    if (!offering || offering.lecturerId.toString() !== lecturerProfile._id.toString()) {
      return ResponseHandler.error(res, 'Unauthorized or offering not found', 403);
    }
    
    const session = await AttendanceService.createSession(courseOfferingId, week, lectureDate, topic);
    const records = await AttendanceService.recordAttendance(session._id, sanitizedRecordsData);
    
    if (req.xhr || req.headers.accept.indexOf('json') > -1) {
      return ResponseHandler.success(res, { session, records }, 'Attendance recorded successfully');
    }
    res.redirect(`/lecturer/attendance?courseOfferingId=${courseOfferingId}&success=true`);
  } catch (err) {
    if (req.xhr || req.headers.accept.indexOf('json') > -1) {
      return next(err);
    }
    const offeringParam = req.body.courseOfferingId ? `?courseOfferingId=${req.body.courseOfferingId}&` : '?';
    res.redirect(`/lecturer/attendance${offeringParam}error=${encodeURIComponent(err.message)}`);
  }
};

exports.getAssessmentsView = async (req, res, next) => {
  try {
    const profile = await LecturerProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) return ResponseHandler.error(res, 'Lecturer profile not found', 404);

    const { courseOfferingId } = req.query;

    const assignedOfferings = await CourseOffering.find({ lecturerId: profile._id, status: { $in: ['Draft', 'Published'] }, isDeleted: { $ne: true } })
      .populate('courseId sessionId')
      .populate({ path: 'semesterId', populate: { path: 'sessionId' } }).lean();

    const AssessmentType = require('../models/AssessmentType');
    let assessmentTypes = await AssessmentType.find({ isActive: { $ne: false } }).sort({ name: 1 }).lean();
    if (assessmentTypes.length === 0) {
      const { DEFAULT_ASSESSMENT_TYPES } = require('../config/assessmentTypes');
      try {
        await AssessmentType.insertMany(DEFAULT_ASSESSMENT_TYPES, { ordered: false });
      } catch (seedErr) {
        // Ignore duplicate key errors from concurrent requests or pre-existing inactive docs
        if (seedErr.code !== 11000 && !(seedErr.writeErrors && seedErr.writeErrors.every(e => e.code === 11000))) {
          throw seedErr;
        }
      }
      // Reactivate any pre-existing default types if they were all marked inactive
      assessmentTypes = await AssessmentType.find({ isActive: { $ne: false } }).sort({ name: 1 }).lean();
      if (assessmentTypes.length === 0) {
        await AssessmentType.updateMany({}, { $set: { isActive: true } });
        assessmentTypes = await AssessmentType.find({ isActive: { $ne: false } }).sort({ name: 1 }).lean();
      }
    }

    let selectedOffering = null;
    let enrolledStudents = [];
    let assessments = [];
    let studentAssessments = [];

    if (courseOfferingId) {
      selectedOffering = assignedOfferings.find(o => o._id.toString() === courseOfferingId);
      if (selectedOffering) {
        const enrollments = await Enrollment.find({ courseOfferingId, status: 'Enrolled' })
          .populate({ path: 'studentId', populate: { path: 'userId' } }).lean();
        enrolledStudents = enrollments
          .map(e => e.studentId)
          .filter(s => s && s.userId && !s.isDeleted);

        assessments = await Assessment.find({ courseOfferingId })
          .populate('assessmentTypeId')
          .sort({ createdAt: 1 })
          .lean();
        const assessmentIds = assessments.map(a => a._id);
        
        const StudentAssessment = require('../models/StudentAssessment');
        studentAssessments = await StudentAssessment.find({ assessmentId: { $in: assessmentIds } }).lean();
      }
    }

    res.render('lecturer/assessments', {
      assignedOfferings,
      selectedOffering,
      assessmentTypes,
      enrolledStudents,
      assessments,
      studentAssessments,
      success: req.query.success,
      error: req.query.error
    });
  } catch (err) {
    next(err);
  }
};

exports.createAssessment = async (req, res, next) => {
  try {
    const profile = await LecturerProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) return ResponseHandler.error(res, 'Lecturer profile not found', 404);

    const { courseOfferingId, title, assessmentTypeId, weight, maximumMarks, description, status, dueDate } = req.body;
    
    const offering = await CourseOffering.findById(courseOfferingId);
    if (!offering || !offering.lecturerId || offering.lecturerId.toString() !== profile._id.toString()) {
      return res.redirect(`/lecturer/assessments?error=Unauthorized`);
    }

    const AssessmentType = require('../models/AssessmentType');
    const assessmentType = await AssessmentType.findOne({ _id: assessmentTypeId, isActive: { $ne: false } }).lean();
    if (!assessmentType) {
      throw new Error('Selected assessment type is invalid or inactive.');
    }

    const trimmedTitle = (title || '').trim();
    if (!trimmedTitle) {
      throw new Error('Assessment title is required.');
    }

    // Validate Maximum Marks
    const numMaxMarks = parseFloat(maximumMarks);
    if (Number.isNaN(numMaxMarks) || numMaxMarks <= 0) {
      throw new Error('Maximum Marks must be greater than zero.');
    }

    // Validate Title Uniqueness (escape regex special characters)
    const escapedTitle = trimmedTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const existingSameTitle = await Assessment.findOne({ 
      courseOfferingId, 
      title: { $regex: new RegExp(`^${escapedTitle}$`, 'i') } 
    });
    if (existingSameTitle) {
      throw new Error('An assessment with this title already exists for this course.');
    }

    // Validate Due Date
    let parsedDueDate = undefined;
    if (dueDate) {
      parsedDueDate = new Date(dueDate);
      if (Number.isNaN(parsedDueDate.getTime())) {
        throw new Error('Please provide a valid due date.');
      }
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      if (parsedDueDate < today) {
        throw new Error('Due date cannot be in the past.');
      }
    }

    // Validate Weight
    const existingAssessments = await Assessment.find({ courseOfferingId });
    const currentTotalWeight = existingAssessments.reduce((sum, a) => sum + (Number(a.weight) || 0), 0);
    const numWeight = parseFloat(weight);
    if (Number.isNaN(numWeight) || numWeight <= 0) {
      throw new Error('Assessment weight must be greater than zero.');
    }
    if (currentTotalWeight + numWeight > 100) {
      throw new Error(`Assessment weight exceeds the remaining allowable weight (${100 - currentTotalWeight}%).`);
    }

    const assessmentStatus = status === 'Published' ? 'Published' : 'Draft';

    const assessment = new Assessment({
      courseOfferingId,
      title: trimmedTitle,
      assessmentTypeId,
      weight: numWeight,
      maximumMarks: numMaxMarks,
      description,
      status: assessmentStatus,
      dueDate: parsedDueDate,
      createdBy: req.user._id
    });
    await assessment.save();

    const msg = assessmentStatus === 'Published' ? 'Assessment published successfully.' : 'Assessment saved as Draft.';
    res.redirect(`/lecturer/assessments?courseOfferingId=${courseOfferingId}&success=${encodeURIComponent(msg)}`);
  } catch (err) {
    const offeringParam = req.body.courseOfferingId ? `?courseOfferingId=${req.body.courseOfferingId}&` : '?';
    res.redirect(`/lecturer/assessments${offeringParam}error=${encodeURIComponent(err.message)}`);
  }
};

exports.publishAssessment = async (req, res, next) => {
  try {
    const profile = await LecturerProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) return ResponseHandler.error(res, 'Lecturer profile not found', 404);

    const assessment = await Assessment.findById(req.params.id).populate('courseOfferingId');
    if (!assessment || !assessment.courseOfferingId || !assessment.courseOfferingId.lecturerId || assessment.courseOfferingId.lecturerId.toString() !== profile._id.toString()) {
      return res.redirect(`/lecturer/assessments?error=Unauthorized`);
    }

    if (assessment.status === 'Published') {
      throw new Error('Assessment is already published.');
    }

    assessment.status = 'Published';
    await assessment.save();

    res.redirect(`/lecturer/assessments?courseOfferingId=${assessment.courseOfferingId._id}&success=${encodeURIComponent('Assessment published successfully.')}`);
  } catch (err) {
    res.redirect(`/lecturer/assessments?error=${encodeURIComponent(err.message)}`);
  }
};

exports.postBulkAssessmentAction = async (req, res, next) => {
  try {
    const { action, assessmentIds } = req.body;
    
    const profile = await LecturerProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) throw new Error('Lecturer profile not found');

    const ids = Array.isArray(assessmentIds) ? assessmentIds : [assessmentIds];
    let successCount = 0;
    let courseOfferingId = null;
    const errors = [];

    for (const assessmentId of ids) {
      try {
        const assessment = await Assessment.findById(assessmentId).populate('courseOfferingId');
        if (!assessment || !assessment.courseOfferingId || !assessment.courseOfferingId.lecturerId || assessment.courseOfferingId.lecturerId.toString() !== profile._id.toString()) {
          throw new Error('Assessment not found or unauthorized.');
        }
        courseOfferingId = assessment.courseOfferingId._id;
        if (action !== 'publish') {
          throw new Error(`Unsupported action: ${action}`);
        }
        if (assessment.status !== 'Draft') {
          throw new Error(`${assessment.title} is already ${assessment.status}.`);
        }
        assessment.status = 'Published';
        await assessment.save();
        successCount++;
      } catch (err) {
        console.error(`Failed to ${action} assessment ${assessmentId}:`, err);
        errors.push(err.message);
      }
    }

    const base = courseOfferingId ? `/lecturer/assessments?courseOfferingId=${courseOfferingId}&` : '/lecturer/assessments?';
    if (successCount === 0) {
      return res.redirect(`${base}error=${encodeURIComponent(errors[0] || 'No draft assessments were published.')}`);
    }

    const successMsg = `${successCount} ${successCount === 1 ? 'assessment' : 'assessments'} successfully published.`;
    const redirectUrl = `${base}success=${encodeURIComponent(successMsg)}${errors.length > 0 ? `&error=${encodeURIComponent(`${errors.length} failed: ${errors[0]}`)}` : ''}`;
    res.redirect(redirectUrl);
  } catch (err) {
    res.redirect(`/lecturer/assessments?error=${encodeURIComponent(err.message)}`);
  }
};

exports.postAssessmentScores = async (req, res, next) => {
  try {
    const { assessmentId, scoresData } = req.body;
    const wantsJson = req.xhr || (req.headers.accept && req.headers.accept.indexOf('json') > -1);
    
    const lecturerProfile = await LecturerProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!lecturerProfile) return ResponseHandler.error(res, 'Lecturer profile not found', 404);

    const assessment = await Assessment.findById(assessmentId);
    if (!assessment) return ResponseHandler.error(res, 'Assessment not found', 404);

    const offering = await CourseOffering.findById(assessment.courseOfferingId);
    if (!offering || !offering.lecturerId || offering.lecturerId.toString() !== lecturerProfile._id.toString()) {
      return ResponseHandler.error(res, 'Unauthorized or offering not found', 403);
    }
    
    const records = await AssessmentService.recordScores(assessmentId, scoresData);
    
    if (wantsJson) {
      return ResponseHandler.success(res, records, 'Scores recorded successfully');
    }
    res.redirect(`/lecturer/assessments?courseOfferingId=${assessment.courseOfferingId}&success=${encodeURIComponent(`Saved ${records.length} score${records.length === 1 ? '' : 's'} for ${assessment.title}.`)}`);
  } catch (err) {
    const wantsJson = req.xhr || (req.headers.accept && req.headers.accept.indexOf('json') > -1);
    if (wantsJson) {
      return next(err);
    }
    const offeringParam = req.body.courseOfferingId ? `?courseOfferingId=${req.body.courseOfferingId}&` : '?';
    res.redirect(`/lecturer/assessments${offeringParam}error=${encodeURIComponent(err.message)}`);
  }
};

exports.getResultsView = async (req, res, next) => {
  try {
    const profile = await LecturerProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) return ResponseHandler.error(res, 'Lecturer profile not found', 404);

    const { courseOfferingId } = req.query;

    const assignedOfferings = await CourseOffering.find({ lecturerId: profile._id, status: { $in: ['Draft', 'Published'] }, isDeleted: { $ne: true } })
      .populate('courseId sessionId')
      .populate({ path: 'semesterId', populate: { path: 'sessionId' } }).lean();

    let selectedOffering = null;
    let enrolledStudents = [];
    let results = [];

    if (courseOfferingId) {
      selectedOffering = assignedOfferings.find(o => o._id.toString() === courseOfferingId);
      if (selectedOffering) {
        const enrollments = await Enrollment.find({ courseOfferingId, status: 'Enrolled' })
          .populate({ path: 'studentId', populate: { path: 'userId' } }).lean();
        
        enrolledStudents = enrollments.map(e => e.studentId);
        const enrollmentIds = enrollments.map(e => e._id);
        
        results = await Result.find({ enrollmentId: { $in: enrollmentIds } })
          .populate({ path: 'enrollmentId', populate: { path: 'studentId', populate: { path: 'userId' } } })
          .lean();
      }
    }

    res.render('lecturer/results', {
      assignedOfferings,
      selectedOffering,
      enrolledStudents,
      results,
      success: req.query.success,
      error: req.query.error
    });
  } catch (err) {
    next(err);
  }
};

exports.postCompileResults = async (req, res, next) => {
  try {
    const profile = await LecturerProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) return ResponseHandler.error(res, 'Lecturer profile not found', 404);

    const { courseOfferingId } = req.body;
    
    const offering = await CourseOffering.findById(courseOfferingId);
    if (!offering || offering.lecturerId.toString() !== profile._id.toString()) {
      throw new Error('Unauthorized to compile results for this course');
    }

    const enrollments = await Enrollment.find({ courseOfferingId, status: 'Enrolled' });
    let compiledCount = 0;
    
    for (const enrollment of enrollments) {
      try {
        await ResultService.saveDraft(enrollment._id, enrollment.studentId, courseOfferingId);
        compiledCount++;
      } catch (err) {
        // Skip if already approved or published
        if (err.message !== 'Cannot modify an approved or published result') {
          console.error(`Error compiling result for enrollment ${enrollment._id}:`, err);
        }
      }
    }

    res.redirect(`/lecturer/results?courseOfferingId=${courseOfferingId}&success=${encodeURIComponent('Successfully compiled ' + compiledCount + ' results.')}`);
  } catch (err) {
    res.redirect(`/lecturer/results?courseOfferingId=${req.body.courseOfferingId}&error=${encodeURIComponent(err.message)}`);
  }
};

exports.submitResults = async (req, res, next) => {
  try {
    const { resultId } = req.body;
    
    const lecturerProfile = await LecturerProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!lecturerProfile) return ResponseHandler.error(res, 'Lecturer profile not found', 404);

    const resultToSubmit = await Result.findById(resultId).populate('enrollmentId');
    if (!resultToSubmit) return ResponseHandler.error(res, 'Result not found', 404);

    const offering = await CourseOffering.findById(resultToSubmit.enrollmentId.courseOfferingId);
    if (!offering || offering.lecturerId.toString() !== lecturerProfile._id.toString()) {
      return ResponseHandler.error(res, 'Unauthorized or offering not found', 403);
    }
    
    const result = await ResultService.submitResult(resultId);
    
    if (req.xhr || req.headers.accept.indexOf('json') > -1) {
      return ResponseHandler.success(res, result, 'Result submitted successfully');
    }
    res.redirect(`/lecturer/results?courseOfferingId=${offering._id}&success=true`);
  } catch (err) {
    if (req.xhr || req.headers.accept.indexOf('json') > -1) {
      return next(err);
    }
    // We don't have courseOfferingId easily available if it failed early, just redirect to /results
    res.redirect(`/lecturer/results?error=${encodeURIComponent(err.message)}`);
  }
};

exports.postSubmitAllResults = async (req, res, next) => {
  try {
    const profile = await LecturerProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) return ResponseHandler.error(res, 'Lecturer profile not found', 404);

    const { courseOfferingId } = req.body;
    
    const offering = await CourseOffering.findById(courseOfferingId);
    if (!offering || offering.lecturerId.toString() !== profile._id.toString()) {
      throw new Error('Unauthorized to submit results for this course');
    }

    const enrollments = await Enrollment.find({ courseOfferingId, status: 'Enrolled' });
    const enrollmentIds = enrollments.map(e => e._id);
    
    const results = await Result.find({ enrollmentId: { $in: enrollmentIds }, status: 'Draft' });
    let submittedCount = 0;
    
    for (const result of results) {
      await ResultService.submitResult(result._id);
      submittedCount++;
    }

    res.redirect(`/lecturer/results?courseOfferingId=${courseOfferingId}&success=${encodeURIComponent('Successfully submitted ' + submittedCount + ' results to the HOD.')}`);
  } catch (err) {
    res.redirect(`/lecturer/results?courseOfferingId=${req.body.courseOfferingId}&error=${encodeURIComponent(err.message)}`);
  }
};

exports.getStudents = async (req, res, next) => {
  try {
    const LecturerProfile = require('../models/LecturerProfile');
    const profile = await LecturerProfile.findOne({ userId: req.user._id, isDeleted: false });
    
    if (!profile || !profile.departmentId) {
      return res.render('lecturer/students', { error: 'Your Lecturer profile is incomplete or not assigned to a department.', students: [] });
    }

    const Department = require('../models/Department');
    const coordinatorDepartment = await Department.findById(profile.departmentId).lean();

    const StudentProfile = require('../models/StudentProfile');
    const User = require('../models/User');
    
    const studentProfiles = await StudentProfile.find({ departmentId: profile.departmentId, level: { $in: profile.assignedLevels || [] } }).lean();
    const userIds = studentProfiles.map(sp => sp.userId);
    
    const students = await User.find({ _id: { $in: userIds } }).lean();
    
    const fullStudents = students.map(student => {
      const sp = studentProfiles.find(p => p.userId.toString() === student._id.toString());
      return { ...student, profile: sp };
    });

    res.render('lecturer/students', { 
      students: fullStudents, 
      assignedLevels: profile.assignedLevels || [],
      coordinatorDepartment,
      success: req.query.success, 
      error: req.query.error,
      tempPassword: req.session.tempPassword || null,
      importSummary: req.session.importSummary || null
    });
    req.session.tempPassword = null;
    req.session.importSummary = null;
  } catch (err) {
    next(err);
  }
};

exports.createStudent = async (req, res, next) => {
  try {
    const LecturerProfile = require('../models/LecturerProfile');
    const profile = await LecturerProfile.findOne({ userId: req.user._id, isDeleted: false });
    
    if (!profile || !profile.departmentId) {
      throw new Error('Lecturer profile not found or department not assigned');
    }

    const { loginIdentifier, email, firstName, lastName, phoneNumber, gender, dateOfBirth, level, admissionYear, programme, departmentId, department } = req.body;

    // Enforce department restriction: Level Coordinators may only add students to their own department
    const Department = require('../models/Department');
    const coordinatorDept = await Department.findById(profile.departmentId).lean();
    if (!coordinatorDept) {
      throw new Error('Your assigned department could not be found.');
    }

    const requestedDept = (departmentId || department || '').toString().trim();
    if (requestedDept) {
      const normalized = requestedDept.toLowerCase();
      const matchesOwnDept =
        requestedDept === coordinatorDept._id.toString() ||
        (coordinatorDept.name && normalized === coordinatorDept.name.trim().toLowerCase()) ||
        (coordinatorDept.code && normalized === coordinatorDept.code.trim().toLowerCase());

      if (!matchesOwnDept) {
        throw new Error(`Unauthorized: You can only add students from your department (${coordinatorDept.name}).`);
      }
    }

    const parsedLevel = parseInt(level, 10);
    if (!Array.isArray(profile.assignedLevels) || profile.assignedLevels.length === 0 || !profile.assignedLevels.map(Number).includes(parsedLevel)) {
      throw new Error('Unauthorized: You can only onboard students for your assigned levels (' + (profile.assignedLevels || []).join(', ') + ')');
    }

    const UserService = require('../services/UserService');
    const tempPassword = lastName.toLowerCase().replace(/[^a-z]/g, '') + '123';

    const user = await UserService.createUser(
      { loginIdentifier, email, loginType: 'REG_NUMBER', password: tempPassword, firstName, lastName, phoneNumber, gender, dateOfBirth },
      { departmentId: profile.departmentId, level: parsedLevel, admissionYear, programme },
      'Student'
    );
    
    user.requiresPasswordChange = true;
    await user.save();

    if (email) {
      const mailer = require('../utils/mailer');
      try {
        await mailer.sendMail(
          email,
          'WAPTS Student Account Created',
          `Welcome to WAPTS. Your student account has been created.\nRegistration Number: ${loginIdentifier}\nTemporary Password: ${tempPassword}\nPlease login to change your password.`
        );
      } catch (mailErr) {
        console.error('Failed to send student welcome email:', mailErr);
      }
    }

    req.session.tempPassword = `Student created. Temporary password for ${loginIdentifier} is: ${tempPassword}`;
    res.redirect('/lecturer/students?success=true');
  } catch (err) {
    res.redirect(`/lecturer/students?error=${encodeURIComponent(err.message)}`);
  }
};

exports.importStudents = async (req, res, next) => {
  try {
    const LecturerProfile = require('../models/LecturerProfile');
    const profile = await LecturerProfile.findOne({ userId: req.user._id, isDeleted: false });
    
    if (!profile || !profile.departmentId) {
      throw new Error('Lecturer profile not found or department not assigned');
    }

    if (!req.file) {
      throw new Error('No file uploaded');
    }

    if (!Array.isArray(profile.assignedLevels) || profile.assignedLevels.length === 0) {
      throw new Error('Unauthorized: You do not have any assigned levels to import students into.');
    }

    const StudentImportService = require('../services/StudentImportService');
    const summary = await StudentImportService.importFromCSV(req.file.path, profile.departmentId, req.user._id, profile.assignedLevels);

    req.session.importSummary = summary;
    res.redirect('/lecturer/students?success=Import%20Completed');
  } catch (err) {
    res.redirect(`/lecturer/students?error=${encodeURIComponent(err.message)}`);
  }
};

function canManageStudent(lecturerProfile, studentProfile) {
  return Boolean(
    lecturerProfile &&
    lecturerProfile.departmentId &&
    Array.isArray(lecturerProfile.assignedLevels) &&
    studentProfile &&
    studentProfile.departmentId &&
    studentProfile.departmentId.toString() === lecturerProfile.departmentId.toString() &&
    lecturerProfile.assignedLevels.map(Number).includes(Number(studentProfile.level))
  );
}

exports.toggleStudentStatus = async (req, res, next) => {
  try {
    const LecturerProfile = require('../models/LecturerProfile');
    const profile = await LecturerProfile.findOne({ userId: req.user._id, isDeleted: false });
    
    if (!profile) throw new Error('Lecturer profile not found');

    const StudentProfile = require('../models/StudentProfile');
    const studentProfile = await StudentProfile.findOne({ userId: req.params.id });

    if (!canManageStudent(profile, studentProfile)) {
      throw new Error('Unauthorized to manage this student');
    }

    const User = require('../models/User');
    const user = await User.findById(req.params.id);
    if (!user) throw new Error('Student user not found');
    user.isDeleted = !user.isDeleted;
    await user.save();

    res.redirect('/lecturer/students?success=true');
  } catch (err) {
    res.redirect(`/lecturer/students?error=${encodeURIComponent(err.message)}`);
  }
};

exports.editStudentRegNumber = async (req, res, next) => {
  try {
    const LecturerProfile = require('../models/LecturerProfile');
    const profile = await LecturerProfile.findOne({ userId: req.user._id, isDeleted: false });
    
    if (!profile) throw new Error('Lecturer profile not found');

    const StudentProfile = require('../models/StudentProfile');
    const studentProfile = await StudentProfile.findOne({ userId: req.params.id });

    if (!canManageStudent(profile, studentProfile)) {
      throw new Error('Unauthorized to manage this student');
    }

    const { newRegNumber } = req.body;
    if (!newRegNumber || !newRegNumber.trim()) {
      throw new Error('Registration number cannot be empty');
    }

    const User = require('../models/User');
    
    // Check if new reg number already exists
    const existingUser = await User.findOne({ loginIdentifier: newRegNumber.trim() });
    if (existingUser && existingUser._id.toString() !== req.params.id) {
      throw new Error(`Registration number ${newRegNumber} is already in use.`);
    }

    const user = await User.findById(req.params.id);
    if (!user) throw new Error('Student user not found');
    user.loginIdentifier = newRegNumber.trim();
    await user.save();

    res.redirect('/lecturer/students?success=Registration+number+updated');
  } catch (err) {
    res.redirect(`/lecturer/students?error=${encodeURIComponent(err.message)}`);
  }
};

const RegistrationService = require('../services/RegistrationService');
const SystemSetting = require('../models/SystemSetting');
const Course = require('../models/Course');

exports.getRegistrationView = async (req, res, next) => {
  try {
    const profile = await LecturerProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) return ResponseHandler.error(res, 'Lecturer profile not found', 404);

    const User = require('../models/User');
    const studentUser = await User.findById(req.params.id);
    if (!studentUser) {
      throw new Error('Student user not found');
    }
    const StudentProfile = require('../models/StudentProfile');
    const studentProfile = await StudentProfile.findOne({ userId: req.params.id });

    if (!canManageStudent(profile, studentProfile)) {
      throw new Error('Unauthorized to manage this student');
    }

    const settings = await SystemSetting.findOne();
    if (!settings || !settings.currentAcademicSession || !settings.currentSemester) {
      throw new Error('Current academic session and semester are not configured');
    }

    const currentEnrollments = await Enrollment.find({
      studentId: studentProfile._id,
      status: 'Enrolled'
    }).populate({
      path: 'courseOfferingId',
      populate: { path: 'courseId' }
    });

    let currentCredits = 0;
    const enrolledOfferingIds = currentEnrollments
      .filter(e => e.courseOfferingId)
      .map(e => e.courseOfferingId._id.toString());
    const enrolledCourses = [];

    for (const enr of currentEnrollments) {
      if (!enr.courseOfferingId || !enr.courseOfferingId.courseId || !enr.courseOfferingId.sessionId || !enr.courseOfferingId.semesterId) {
        continue;
      }
      if (enr.courseOfferingId.sessionId.toString() === settings.currentAcademicSession.toString() &&
          enr.courseOfferingId.semesterId.toString() === settings.currentSemester.toString()) {
        currentCredits += enr.courseOfferingId.courseId.creditUnits;
        enrolledCourses.push(enr);
      }
    }

    const allOfferings = await CourseOffering.find({
      sessionId: settings.currentAcademicSession,
      semesterId: settings.currentSemester,
      status: 'Published'
    }).populate('courseId').lean();

    const availableOfferings = allOfferings.filter(o =>
      o.courseId &&
      o.courseId.departmentId &&
      o.courseId.departmentId.toString() === profile.departmentId.toString() &&
      !enrolledOfferingIds.includes(o._id.toString())
    );

    const recommendedOfferings = availableOfferings.filter(o => o.courseId.level === studentProfile.level);
    const otherOfferings = availableOfferings.filter(o => o.courseId.level !== studentProfile.level);

    res.render('lecturer/registration', {
      studentUser,
      studentProfile,
      currentCredits,
      maxCreditLoad: settings.maxCreditLoad,
      enrollments: enrolledCourses,
      enrolledCourses,
      recommendedOfferings,
      otherOfferings,
      error: req.query.error,
      success: req.query.success
    });
  } catch (err) {
    res.redirect(`/lecturer/students?error=${encodeURIComponent(err.message)}`);
  }
};

exports.postCohortRegistration = async (req, res, next) => {
  try {
    const profile = await LecturerProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) throw new Error('Lecturer profile not found');
    if (!profile.departmentId) throw new Error('Your lecturer profile is not assigned to a department');

    const parsedLevel = parseInt(req.body.level, 10);
    if (Number.isNaN(parsedLevel)) {
      throw new Error('Please select a valid cohort level');
    }

    if (!Array.isArray(profile.assignedLevels) || !profile.assignedLevels.map(Number).includes(parsedLevel)) {
      throw new Error('Unauthorized level');
    }

    const settings = await SystemSetting.findOne();
    if (!settings || !settings.currentAcademicSession || !settings.currentSemester) {
      throw new Error('Current academic session and semester must be configured in Admin Settings');
    }

    const result = await RegistrationService.applyCohortRegistration(
      parsedLevel,
      profile.departmentId,
      settings.currentAcademicSession,
      settings.currentSemester,
      req.user._id
    );

    const summaryError = result.errors.length > 0
      ? `Issues (${result.errors.length}): ${result.errors.slice(0, 3).join(' | ')}${result.errors.length > 3 ? ` (+${result.errors.length - 3} more)` : ''}`
      : '';

    if (result.successCount === 0 && result.alreadyEnrolledCount === result.studentsProcessed) {
      return res.redirect(
        `/lecturer/students?success=${encodeURIComponent(`All ${result.studentsProcessed} students in ${parsedLevel} Level are already registered for all ${result.offeringsFound} published course(s).`)}`
      );
    }

    if (result.successCount === 0 && result.errors.length > 0) {
      return res.redirect(
        `/lecturer/students?error=${encodeURIComponent(`Cohort registration failed for ${parsedLevel} Level. ${summaryError}`)}`
      );
    }

    const parts = [
      `Registered ${result.successCount}/${result.studentsProcessed} students (${result.totalEnrollments} new enrollment${result.totalEnrollments === 1 ? '' : 's'} across ${result.offeringsFound} course${result.offeringsFound === 1 ? '' : 's'})`
    ];
    if (result.alreadyEnrolledCount > 0) {
      parts.push(`${result.alreadyEnrolledCount} already enrolled`);
    }

    const redirectUrl = `/lecturer/students?success=${encodeURIComponent(`Cohort Registration complete: ${parts.join(', ')}.`)}${summaryError ? `&error=${encodeURIComponent(summaryError)}` : ''}`;
    res.redirect(redirectUrl);
  } catch (err) {
    res.redirect(`/lecturer/students?error=${encodeURIComponent(err.message)}`);
  }
};

exports.postRecommendedRegistration = async (req, res, next) => {
  try {
    const profile = await LecturerProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) throw new Error('Lecturer profile not found');

    const StudentProfile = require('../models/StudentProfile');
    const studentProfile = await StudentProfile.findOne({ userId: req.params.id });

    if (!canManageStudent(profile, studentProfile)) {
      throw new Error('Unauthorized to manage this student');
    }

    const settings = await SystemSetting.findOne();
    if (!settings || !settings.currentAcademicSession || !settings.currentSemester) {
      throw new Error('Current academic session and semester must be configured in Admin Settings');
    }

    const result = await RegistrationService.applyRecommendedRegistration(
      studentProfile._id,
      studentProfile.level,
      profile.departmentId,
      settings.currentAcademicSession,
      settings.currentSemester,
      req.user._id
    );

    if (result.errors.length > 0) {
      res.redirect(`/lecturer/students/${req.params.id}/registration?error=${encodeURIComponent('Some courses could not be added: ' + result.errors.join(', '))}`);
    } else {
      res.redirect(`/lecturer/students/${req.params.id}/registration?success=Recommended%20courses%20added`);
    }
  } catch (err) {
    res.redirect(`/lecturer/students/${req.params.id}/registration?error=${encodeURIComponent(err.message)}`);
  }
};

exports.postAddCourse = async (req, res, next) => {
  try {
    const profile = await LecturerProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) throw new Error('Lecturer profile not found');

    const StudentProfile = require('../models/StudentProfile');
    const studentProfile = await StudentProfile.findOne({ userId: req.params.id });

    if (!canManageStudent(profile, studentProfile)) {
      throw new Error('Unauthorized to manage this student');
    }

    await RegistrationService.registerStudent(studentProfile._id, req.body.courseOfferingId, req.user._id);

    res.redirect(`/lecturer/students/${req.params.id}/registration?success=Course%20added`);
  } catch (err) {
    res.redirect(`/lecturer/students/${req.params.id}/registration?error=${encodeURIComponent(err.message)}`);
  }
};

exports.postRemoveCourse = async (req, res, next) => {
  try {
    const profile = await LecturerProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) throw new Error('Lecturer profile not found');

    const StudentProfile = require('../models/StudentProfile');
    const studentProfile = await StudentProfile.findOne({ userId: req.params.id });

    if (!canManageStudent(profile, studentProfile)) {
      throw new Error('Unauthorized to manage this student');
    }

    await RegistrationService.removeRegistration(studentProfile._id, req.body.courseOfferingId, req.user._id);

    res.redirect(`/lecturer/students/${req.params.id}/registration?success=Course%20removed`);
  } catch (err) {
    res.redirect(`/lecturer/students/${req.params.id}/registration?error=${encodeURIComponent(err.message)}`);
  }
};

exports.postBulkRegistrationAction = async (req, res, next) => {
  try {
    const { action, courseOfferingIds } = req.body;
    
    const profile = await LecturerProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) throw new Error('Lecturer profile not found');

    const StudentProfile = require('../models/StudentProfile');
    const studentProfile = await StudentProfile.findOne({ userId: req.params.id });

    if (!canManageStudent(profile, studentProfile)) {
      throw new Error('Unauthorized to manage this student');
    }

    let successCount = 0;
    
    for (const offeringId of courseOfferingIds) {
      try {
        if (action === 'register') {
          await RegistrationService.registerStudent(studentProfile._id, offeringId, req.user._id);
        } else if (action === 'drop') {
          await RegistrationService.removeRegistration(studentProfile._id, offeringId, req.user._id);
        }
        successCount++;
      } catch (err) {
        console.error(`Failed to ${action} offering ${offeringId} for student ${studentProfile._id}:`, err);
      }
    }

    res.redirect(`/lecturer/students/${req.params.id}/registration?success=${successCount}+courses+successfully+${action}ed`);
  } catch (err) {
    res.redirect(`/lecturer/students/${req.params.id}/registration?error=${encodeURIComponent(err.message)}`);
  }
};
