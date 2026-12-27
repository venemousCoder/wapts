const DashboardSnapshot = require('../models/DashboardSnapshot');
const ResultService = require('../services/ResultService');
const ResponseHandler = require('../utils/responseHandler');

exports.getDashboard = async (req, res, next) => {
  try {
    const HodProfile = require('../models/HodProfile');
    const profile = await HodProfile.findOne({ userId: req.user._id, isDeleted: false });
    
    if (!profile) {
      if (req.xhr || req.headers.accept.indexOf('json') > -1) {
        return ResponseHandler.error(res, 'HOD profile not found', 404);
      }
      return res.render('hod/dashboard', { 
        pendingApprovals: 0, 
        activeCourses: 0, 
        totalStudents: 0, 
        staffCount: 0, 
        recentSubmissions: [],
        error: 'Your HOD profile is incomplete or not assigned to a department.'
      });
    }

    const Course = require('../models/Course');
    const courses = await Course.find({ departmentId: profile.departmentId, isDeleted: false }).lean();
    const courseIds = courses.map(c => c._id);

    const CourseOffering = require('../models/CourseOffering');
    const offerings = await CourseOffering.find({ courseId: { $in: courseIds } }).lean();
    const offeringIds = offerings.map(o => o._id);

    const Enrollment = require('../models/Enrollment');
    const enrollments = await Enrollment.find({ courseOfferingId: { $in: offeringIds } }).lean();
    const enrollmentIds = enrollments.map(e => e._id);

    const Result = require('../models/Result');
    const pendingApprovals = await Result.countDocuments({ enrollmentId: { $in: enrollmentIds }, status: 'Submitted' });

    const StudentProfile = require('../models/StudentProfile');
    const totalStudents = await StudentProfile.countDocuments({ departmentId: profile.departmentId, isDeleted: false });

    const LecturerProfile = require('../models/LecturerProfile');
    const staffCount = await LecturerProfile.countDocuments({ departmentId: profile.departmentId, isDeleted: false });

    const recentSubmissions = await Result.find({ enrollmentId: { $in: enrollmentIds }, status: 'Submitted' })
      .populate({ 
        path: 'enrollmentId', 
        populate: { 
          path: 'courseOfferingId', 
          populate: [
            { path: 'courseId' },
            { path: 'lecturerId', populate: { path: 'userId' } }
          ]
        } 
      })
      .sort({ updatedAt: -1 })
      .limit(50)
      .lean();

    const data = {
      pendingApprovals,
      activeCourses: courses.length,
      totalStudents,
      staffCount,
      recentSubmissions
    };

    if (req.xhr || req.headers.accept.indexOf('json') > -1) {
      return ResponseHandler.success(res, data);
    }
    res.render('hod/dashboard', data);
  } catch (err) {
    next(err);
  }
};

exports.getReviewView = async (req, res, next) => {
  try {
    const HodProfile = require('../models/HodProfile');
    const profile = await HodProfile.findOne({ userId: req.user._id, isDeleted: false });
    
    if (!profile) {
      if (req.xhr || req.headers.accept.indexOf('json') > -1) {
        return ResponseHandler.error(res, 'HOD profile not found', 404);
      }
      return res.render('hod/review', { 
        results: [],
        error: 'Your HOD profile is incomplete or not assigned to a department.'
      });
    }

    const Course = require('../models/Course');
    const courses = await Course.find({ departmentId: profile.departmentId, isDeleted: false }).lean();
    const courseIds = courses.map(c => c._id);

    const CourseOffering = require('../models/CourseOffering');
    const offerings = await CourseOffering.find({ courseId: { $in: courseIds } }).lean();
    const offeringIds = offerings.map(o => o._id);

    const Enrollment = require('../models/Enrollment');
    const enrollments = await Enrollment.find({ courseOfferingId: { $in: offeringIds } }).lean();
    const enrollmentIds = enrollments.map(e => e._id);

    const Result = require('../models/Result');
    const results = await Result.find({ enrollmentId: { $in: enrollmentIds }, status: { $in: ['Submitted', 'Approved'] } })
      .populate({ 
        path: 'enrollmentId', 
        populate: [
          { path: 'studentId', populate: { path: 'userId' } },
          { path: 'courseOfferingId', populate: { path: 'courseId' } }
        ] 
      })
      .lean();

    res.render('hod/review', { 
      results,
      success: req.query.success,
      error: req.query.error
    });
  } catch (err) {
    next(err);
  }
};

exports.approveResult = async (req, res, next) => {
  try {
    const { resultId } = req.body;
    const result = await ResultService.approveResult(resultId);
    if (req.xhr || req.headers.accept.indexOf('json') > -1) {
      return ResponseHandler.success(res, result, 'Result approved successfully');
    }
    res.redirect('/hod/results/review?success=true');
  } catch (err) {
    if (req.xhr || req.headers.accept.indexOf('json') > -1) {
      return next(err);
    }
    res.redirect(`/hod/results/review?error=${encodeURIComponent(err.message)}`);
  }
};

exports.publishResult = async (req, res, next) => {
  try {
    const { resultId } = req.body;
    const result = await ResultService.publishResult(resultId);
    if (req.xhr || req.headers.accept.indexOf('json') > -1) {
      return ResponseHandler.success(res, result, 'Result published successfully');
    }
    res.redirect('/hod/results/review?success=true');
  } catch (err) {
    if (req.xhr || req.headers.accept.indexOf('json') > -1) {
      return next(err);
    }
    res.redirect(`/hod/results/review?error=${encodeURIComponent(err.message)}`);
  }
};

exports.postBulkAction = async (req, res, next) => {
  try {
    const { action, resultIds } = req.body;
    let successCount = 0;
    
    for (const resultId of resultIds) {
      try {
        if (action === 'approve') {
          await ResultService.approveResult(resultId);
          successCount++;
        } else if (action === 'publish') {
          await ResultService.publishResult(resultId);
          successCount++;
        }
      } catch (err) {
        console.error(`Failed to ${action} result ${resultId}:`, err);
        // Continue processing others
      }
    }
    
    res.redirect(`/hod/results/review?success=${successCount}+results+successfully+${action}d`);
  } catch (err) {
    res.redirect(`/hod/results/review?error=${encodeURIComponent(err.message)}`);
  }
};

exports.postPublishAllResults = async (req, res, next) => {
  try {
    const Result = require('../models/Result');
    const Course = require('../models/Course');
    const CourseOffering = require('../models/CourseOffering');
    const Enrollment = require('../models/Enrollment');
    const HodProfile = require('../models/HodProfile');
    
    const profile = await HodProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) return ResponseHandler.error(res, 'HOD profile not found', 404);
    
    const courses = await Course.find({ departmentId: profile.departmentId, isDeleted: false }).lean();
    const courseIds = courses.map(c => c._id);

    const offerings = await CourseOffering.find({ courseId: { $in: courseIds } }).lean();
    const offeringIds = offerings.map(o => o._id);

    const enrollments = await Enrollment.find({ courseOfferingId: { $in: offeringIds } });
    const enrollmentIds = enrollments.map(e => e._id);
    
    const results = await Result.find({ enrollmentId: { $in: enrollmentIds }, status: 'Approved' });
    let publishedCount = 0;
    
    for (const result of results) {
      await ResultService.publishResult(result._id);
      publishedCount++;
    }

    res.redirect(`/hod/results/review?success=${encodeURIComponent('Successfully published ' + publishedCount + ' approved results.')}`);
  } catch (err) {
    res.redirect(`/hod/results/review?error=${encodeURIComponent(err.message)}`);
  }
};

exports.postBulkLecturerRequestAction = async (req, res, next) => {
  try {
    const { action, requestIds, reason } = req.body;
    const HodProfile = require('../models/HodProfile');
    const profile = await HodProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) throw new Error('HOD profile not found');

    const LecturerRequest = require('../models/LecturerRequest');
    const UserService = require('../services/UserService');
    const AuditService = require('../services/AuditService');
    const mailer = require('../utils/mailer');
    
    let successCount = 0;
    
    for (const requestId of requestIds) {
      try {
        const request = await LecturerRequest.findById(requestId);
        if (!request || request.departmentId.toString() !== profile.departmentId.toString()) {
          continue;
        }

        if (request.status === 'Pending') {
          if (action === 'approve') {
            // Deterministic temp password (lowercase last name + 123)
            const tempPassword = request.lastName.toLowerCase().replace(/[^a-z]/g, '') + '123';

            const user = await UserService.createUser(
              {
                loginIdentifier: request.staffNumber,
                loginType: 'INSTITUTIONAL_EMAIL',
                password: tempPassword,
                firstName: request.firstName,
                lastName: request.lastName,
                email: request.email,
                phoneNumber: request.phone
              },
              {
                departmentId: request.departmentId,
                designation: request.academicRank
              },
              'Lecturer'
            );

            user.requiresPasswordChange = true;
            await user.save();

            request.status = 'Approved';
            request.reviewedBy = req.user._id;
            request.reviewedAt = new Date();
            await request.save();

            await AuditService.log('APPROVE_LECTURER_REQUEST', 'LecturerRequest', request._id, request, null, req.user._id, req.ip, 'System');

            try {
              await mailer.sendMail(
                request.email,
                'WAPTS Account Approved',
                `Your account has been approved. Your username is ${request.staffNumber} or ${request.email} and your temporary password is ${tempPassword}. Please login to change it.`
              );
            } catch (mailErr) {
              console.error('Failed to send approval email:', mailErr);
            }
          } else if (action === 'reject') {
            request.status = 'Rejected';
            request.rejectionReason = reason || 'Bulk rejected by HOD';
            request.reviewedBy = req.user._id;
            request.reviewedAt = new Date();
            await request.save();

            await AuditService.log('REJECT_LECTURER_REQUEST', 'LecturerRequest', request._id, request, null, req.user._id, req.ip, 'System');
          }
          successCount++;
        }
      } catch (err) {
        console.error(`Failed to ${action} request ${requestId}:`, err);
      }
    }
    
    res.redirect(`/hod/lecturer-requests?success=${successCount}+requests+successfully+${action}d`);
  } catch (err) {
    res.redirect(`/hod/lecturer-requests?error=${encodeURIComponent(err.message)}`);
  }
};

exports.postBulkOfferingAction = async (req, res, next) => {
  try {
    const HodProfile = require('../models/HodProfile');
    const profile = await HodProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) throw new Error('HOD profile not found');

    const { action, offeringIds } = req.body;
    const CourseOffering = require('../models/CourseOffering');
    const Semester = require('../models/Semester');
    const AuditService = require('../services/AuditService');

    const ids = Array.isArray(offeringIds) ? offeringIds : [offeringIds];
    let successCount = 0;
    const errors = [];

    for (const offeringId of ids) {
      try {
        const offering = await CourseOffering.findById(offeringId).populate('courseId');
        if (!offering || !offering.courseId || offering.courseId.departmentId.toString() !== profile.departmentId.toString()) {
          throw new Error('Course offering not found or unauthorized');
        }
        if (action !== 'publish') {
          throw new Error(`Unsupported action: ${action}`);
        }
        if (offering.status !== 'Draft') {
          throw new Error(`${offering.courseId.code} is already ${offering.status}`);
        }
        if (!offering.lecturerId) {
          throw new Error(`${offering.courseId.code}: Cannot publish offering without an assigned lecturer`);
        }
        const semester = await Semester.findById(offering.semesterId).lean();
        if (!semester || semester.sessionId.toString() !== offering.sessionId.toString()) {
          throw new Error(`${offering.courseId.code}: Semester does not match the offering's academic session`);
        }
        offering.status = 'Published';
        await offering.save();
        await AuditService.log('PUBLISH_COURSE_OFFERING', 'CourseOffering', offering._id, req.user, { status: 'Draft' }, { status: 'Published' }, req.ip, 'System');
        successCount++;
      } catch (err) {
        console.error(`Failed to ${action} offering ${offeringId}:`, err);
        errors.push(err.message);
      }
    }

    if (successCount === 0) {
      const errorMsg = errors.length > 0 ? errors[0] : 'No draft offerings were published.';
      return res.redirect(`/hod/offerings?error=${encodeURIComponent(errorMsg)}`);
    }

    const successMsg = `${successCount} ${successCount === 1 ? 'offering' : 'offerings'} successfully published.`;
    const redirectUrl = `/hod/offerings?success=${encodeURIComponent(successMsg)}${errors.length > 0 ? `&error=${encodeURIComponent(`${errors.length} failed: ${errors[0]}`)}` : ''}`;
    res.redirect(redirectUrl);
  } catch (err) {
    res.redirect(`/hod/offerings?error=${encodeURIComponent(err.message)}`);
  }
};

exports.getCoordinators = async (req, res, next) => {
  try {
    const HodProfile = require('../models/HodProfile');
    const profile = await HodProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) return res.render('hod/coordinators', { error: 'HOD profile not found', lecturers: [] });

    const LecturerProfile = require('../models/LecturerProfile');
    const User = require('../models/User');

    const lecturerProfiles = await LecturerProfile.find({ departmentId: profile.departmentId, isDeleted: false }).lean();
    const userIds = lecturerProfiles.map(lp => lp.userId);
    const lecturers = await User.find({ _id: { $in: userIds } }).lean();

    const fullLecturers = lecturers.map(lecturer => {
      const lp = lecturerProfiles.find(p => p.userId.toString() === lecturer._id.toString());
      return { ...lecturer, profile: lp };
    });

    res.render('hod/coordinators', {
      lecturers: fullLecturers,
      success: req.query.success,
      error: req.query.error
    });
  } catch (err) {
    next(err);
  }
};

exports.assignCoordinator = async (req, res, next) => {
  try {
    const HodProfile = require('../models/HodProfile');
    const profile = await HodProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) throw new Error('HOD profile not found');

    const LecturerProfile = require('../models/LecturerProfile');
    const lecturerProfile = await LecturerProfile.findOne({ userId: req.params.id, departmentId: profile.departmentId, isDeleted: false });
    if (!lecturerProfile) throw new Error('Lecturer not found in your department');

    const { assignedLevels } = req.body;
    if (!assignedLevels) throw new Error('Assigned levels required');

    let levels = assignedLevels.split(',').map(l => parseInt(l.trim())).filter(l => !isNaN(l));
    if (levels.length === 0) throw new Error('Invalid assigned levels');

    if (!lecturerProfile.responsibilities.includes('LEVEL_COORDINATOR')) {
      lecturerProfile.responsibilities.push('LEVEL_COORDINATOR');
    }
    lecturerProfile.assignedLevels = levels;
    await lecturerProfile.save();

    res.redirect('/hod/coordinators?success=Level%20Coordinator%20Assigned');
  } catch (err) {
    res.redirect(`/hod/coordinators?error=${encodeURIComponent(err.message)}`);
  }
};

exports.removeCoordinator = async (req, res, next) => {
  try {
    const HodProfile = require('../models/HodProfile');
    const profile = await HodProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) throw new Error('HOD profile not found');

    const LecturerProfile = require('../models/LecturerProfile');
    const lecturerProfile = await LecturerProfile.findOne({ userId: req.params.id, departmentId: profile.departmentId, isDeleted: false });
    if (!lecturerProfile) throw new Error('Lecturer not found in your department');

    lecturerProfile.responsibilities = lecturerProfile.responsibilities.filter(r => r !== 'LEVEL_COORDINATOR');
    lecturerProfile.assignedLevels = [];
    await lecturerProfile.save();

    res.redirect('/hod/coordinators?success=Level%20Coordinator%20Removed');
  } catch (err) {
    res.redirect(`/hod/coordinators?error=${encodeURIComponent(err.message)}`);
  }
};

exports.getLecturerRequests = async (req, res, next) => {
  try {
    const HodProfile = require('../models/HodProfile');
    const profile = await HodProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) throw new Error('HOD profile not found');

    const LecturerRequest = require('../models/LecturerRequest');
    const requests = await LecturerRequest.find({ departmentId: profile.departmentId }).sort({ createdAt: -1 }).lean();

    res.render('hod/lecturer-requests', { requests, success: req.query.success, error: req.query.error });
  } catch (err) {
    next(err);
  }
};

exports.approveLecturerRequest = async (req, res, next) => {
  try {
    const HodProfile = require('../models/HodProfile');
    const profile = await HodProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) throw new Error('HOD profile not found');

    const LecturerRequest = require('../models/LecturerRequest');
    const request = await LecturerRequest.findById(req.params.id);
    
    if (!request || request.departmentId.toString() !== profile.departmentId.toString()) {
      throw new Error('Request not found or unauthorized');
    }
    
    if (request.status !== 'Pending') {
      throw new Error('Request has already been processed');
    }

    const UserService = require('../services/UserService');
    const AuditService = require('../services/AuditService');
    
    // Deterministic temp password (lowercase last name + 123)
    const tempPassword = request.lastName.toLowerCase().replace(/[^a-z]/g, '') + '123';
    
    const user = await UserService.createUser(
      {
        loginIdentifier: request.staffNumber,
        loginType: 'INSTITUTIONAL_EMAIL',
        password: tempPassword,
        firstName: request.firstName,
        lastName: request.lastName,
        email: request.email,
        phoneNumber: request.phone
      },
      {
        departmentId: request.departmentId,
        designation: request.academicRank
      },
      'Lecturer'
    );
    
    user.requiresPasswordChange = true;
    await user.save();

    request.status = 'Approved';
    request.reviewedBy = req.user._id;
    request.reviewedAt = new Date();
    await request.save();

    await AuditService.log('APPROVE_LECTURER_REQUEST', 'LecturerRequest', request._id, request, null, req.user._id, req.ip, 'System');

    // Send email notification
    const mailer = require('../utils/mailer');
    try {
      await mailer.sendMail(
        request.email,
        'WAPTS Account Approved',
        `Your account has been approved. Your username is ${request.staffNumber} or ${request.email} and your temporary password is ${tempPassword}. Please login to change it.`
      );
    } catch (mailErr) {
      console.error('Failed to send approval email:', mailErr);
    }

    res.redirect('/hod/lecturer-requests?success=Request%20Approved');
  } catch (err) {
    res.redirect(`/hod/lecturer-requests?error=${encodeURIComponent(err.message)}`);
  }
};

exports.rejectLecturerRequest = async (req, res, next) => {
  try {
    const HodProfile = require('../models/HodProfile');
    const profile = await HodProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) throw new Error('HOD profile not found');

    const LecturerRequest = require('../models/LecturerRequest');
    const request = await LecturerRequest.findById(req.params.id);
    
    if (!request || request.departmentId.toString() !== profile.departmentId.toString()) {
      throw new Error('Request not found or unauthorized');
    }

    if (request.status !== 'Pending') {
      throw new Error('Request has already been processed');
    }

    request.status = 'Rejected';
    request.rejectionReason = req.body.reason || 'No reason provided';
    request.reviewedBy = req.user._id;
    request.reviewedAt = new Date();
    await request.save();

    const AuditService = require('../services/AuditService');
    await AuditService.log('REJECT_LECTURER_REQUEST', 'LecturerRequest', request._id, request, null, req.user._id, req.ip, 'System');

    console.log(`[EMAIL SIMULATION] To: ${request.email} | Subject: WAPTS Account Rejected | Body: Your account request was rejected. Reason: ${request.rejectionReason}`);

    res.redirect('/hod/lecturer-requests?success=Request%20Rejected');
  } catch (err) {
    res.redirect(`/hod/lecturer-requests?error=${encodeURIComponent(err.message)}`);
  }
};


exports.getCourses = async (req, res, next) => {
  try {
    const HodProfile = require('../models/HodProfile');
    const profile = await HodProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) {
      return res.render('hod/courses', { courses: [], error: 'Your HOD profile is incomplete or not assigned to a department.' });
    }

    const Course = require('../models/Course');
    const courses = await Course.find({ departmentId: profile.departmentId }).lean();
    if (req.xhr || req.headers.accept.indexOf('json') > -1) {
      return ResponseHandler.success(res, courses);
    }
    res.render('hod/courses', { courses, success: req.query.success, error: req.query.error });
  } catch (err) {
    next(err);
  }
};

exports.createCourse = async (req, res, next) => {
  try {
    const HodProfile = require('../models/HodProfile');
    const profile = await HodProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) throw new Error('HOD profile not found');

    const { code, title, creditUnits, description, programme, level } = req.body;
    const Course = require('../models/Course');
    const course = new Course({ 
      code, title, creditUnits, description, programme, level, 
      departmentId: profile.departmentId 
    });
    await course.save();

    const AuditService = require('../services/AuditService');
    await AuditService.log('CREATE_COURSE', 'Course', course._id, course, null, req.user._id, req.ip, 'System');

    if (req.xhr || req.headers.accept.indexOf('json') > -1) {
      return ResponseHandler.success(res, course, 'Course created successfully');
    }
    res.redirect('/hod/courses?success=true');
  } catch (err) {
    if (req.xhr || req.headers.accept.indexOf('json') > -1) {
      return next(err);
    }
    res.redirect(`/hod/courses?error=${encodeURIComponent(err.message)}`);
  }
};

exports.updateCourse = async (req, res, next) => {
  try {
    const HodProfile = require('../models/HodProfile');
    const profile = await HodProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) throw new Error('HOD profile not found');

    const { code, title, creditUnits, description, programme, level } = req.body;
    const Course = require('../models/Course');
    const course = await Course.findById(req.params.id);
    
    if (!course || course.departmentId.toString() !== profile.departmentId.toString()) {
      throw new Error('Course not found or unauthorized');
    }

    const oldData = course.toObject();
    course.code = code;
    course.title = title;
    course.creditUnits = creditUnits;
    course.description = description;
    course.programme = programme;
    course.level = level;
    await course.save();

    const AuditService = require('../services/AuditService');
    await AuditService.log('UPDATE_COURSE', 'Course', course._id, course, oldData, req.user._id, req.ip, 'System');

    res.redirect('/hod/courses?success=true');
  } catch (err) {
    res.redirect(`/hod/courses?error=${encodeURIComponent(err.message)}`);
  }
};

exports.toggleCourseStatus = async (req, res, next) => {
  try {
    const HodProfile = require('../models/HodProfile');
    const profile = await HodProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) throw new Error('HOD profile not found');

    const Course = require('../models/Course');
    const course = await Course.findById(req.params.id);
    
    if (!course || course.departmentId.toString() !== profile.departmentId.toString()) {
      throw new Error('Course not found or unauthorized');
    }

    course.status = course.status === 'Active' ? 'Archived' : 'Active';
    // also set isDeleted for backward compatibility if needed, or simply rely on status
    course.isDeleted = (course.status === 'Archived');
    if (course.isDeleted) {
      course.deletedAt = new Date();
    } else {
      course.deletedAt = null;
    }
    await course.save();

    const AuditService = require('../services/AuditService');
    await AuditService.log('ARCHIVE_COURSE', 'Course', course._id, course, null, req.user._id, req.ip, 'System');

    res.redirect('/hod/courses?success=true');
  } catch (err) {
    res.redirect(`/hod/courses?error=${encodeURIComponent(err.message)}`);
  }
};

exports.getOfferings = async (req, res, next) => {
  try {
    const HodProfile = require('../models/HodProfile');
    const profile = await HodProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) {
      return res.render('hod/course-offerings', { offerings: [], courses: [], sessions: [], semesters: [], lecturers: [], activeSettings: null, error: 'Your HOD profile is incomplete or not assigned to a department.' });
    }

    const Course = require('../models/Course');
    const courses = await Course.find({
      departmentId: profile.departmentId,
      isDeleted: { $ne: true },
      status: { $ne: 'Archived' }
    }).sort({ level: 1, code: 1 }).lean();
    const allDeptCourseIds = (await Course.find({ departmentId: profile.departmentId }).select('_id').lean()).map(c => c._id);

    const CourseOffering = require('../models/CourseOffering');
    const offerings = await CourseOffering.find({ courseId: { $in: allDeptCourseIds }, isDeleted: { $ne: true } })
      .populate('courseId')
      .populate('sessionId')
      .populate({ path: 'semesterId', populate: { path: 'sessionId' } })
      .populate({ path: 'lecturerId', populate: { path: 'userId' } })
      .sort({ createdAt: -1 })
      .lean();

    const AcademicSession = require('../models/AcademicSession');
    const Semester = require('../models/Semester');
    const SystemSetting = require('../models/SystemSetting');
    const LecturerProfile = require('../models/LecturerProfile');
    const User = require('../models/User');

    const [sessions, semesters, activeSettings] = await Promise.all([
      AcademicSession.find().sort({ createdAt: -1 }).lean(),
      Semester.find().populate('sessionId').sort({ createdAt: -1 }).lean(),
      SystemSetting.findOne().populate('currentAcademicSession currentSemester').lean()
    ]);
    
    // Find lecturers in this department
    const lecturerProfiles = await LecturerProfile.find({ departmentId: profile.departmentId, isDeleted: false }).lean();
    const lecturerUserIds = lecturerProfiles.map(l => l.userId);
    const lecturerUsers = await User.find({ _id: { $in: lecturerUserIds }, isDeleted: false }).lean();
    
    const lecturers = lecturerProfiles.map(lp => {
      const u = lecturerUsers.find(u => u._id.toString() === lp.userId.toString());
      return { ...lp, user: u };
    });

    res.render('hod/course-offerings', { 
      offerings, courses, sessions, semesters, lecturers, activeSettings,
      success: req.query.success, error: req.query.error 
    });
  } catch (err) {
    next(err);
  }
};

exports.createOffering = async (req, res, next) => {
  try {
    const HodProfile = require('../models/HodProfile');
    const profile = await HodProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) throw new Error('HOD profile not found');

    const { courseId, sessionId, semesterId, capacity } = req.body;
    const parsedCapacity = parseInt(capacity, 10);
    if (Number.isNaN(parsedCapacity) || parsedCapacity < 1) {
      throw new Error('Capacity must be a positive number.');
    }
    
    const Course = require('../models/Course');
    const course = await Course.findById(courseId);
    if (!course || course.departmentId.toString() !== profile.departmentId.toString()) {
      throw new Error('Course not found or unauthorized');
    }
    if (course.isDeleted === true || course.status === 'Archived') {
      throw new Error('Cannot create an offering for an archived course.');
    }

    const AcademicSession = require('../models/AcademicSession');
    const Semester = require('../models/Semester');
    const [session, semester] = await Promise.all([
      AcademicSession.findById(sessionId).lean(),
      Semester.findById(semesterId).lean()
    ]);
    if (!session) {
      throw new Error('Selected academic session was not found.');
    }
    if (!semester) {
      throw new Error('Selected semester was not found.');
    }
    if (!semester.sessionId || semester.sessionId.toString() !== session._id.toString()) {
      throw new Error(`Selected semester (${semester.name}) does not belong to the selected academic session (${session.name}).`);
    }

    const CourseOffering = require('../models/CourseOffering');
    
    // Check for duplicates
    const existing = await CourseOffering.findOne({ courseId, sessionId, semesterId, isDeleted: { $ne: true } });
    if (existing) {
      throw new Error(`An offering for ${course.code} in ${session.name} - ${semester.name} already exists.`);
    }

    const offering = new CourseOffering({ 
      courseId, sessionId, semesterId, capacity: parsedCapacity, status: 'Draft' 
    });
    await offering.save();

    const AuditService = require('../services/AuditService');
    await AuditService.log('CREATE_COURSE_OFFERING', 'CourseOffering', offering._id, req.user, null, { courseId, sessionId, semesterId, capacity: parsedCapacity }, req.ip, 'System');

    res.redirect(`/hod/offerings?success=${encodeURIComponent(`Offering created for ${course.code} (${session.name} - ${semester.name}).`)}`);
  } catch (err) {
    res.redirect(`/hod/offerings?error=${encodeURIComponent(err.message)}`);
  }
};

exports.publishOffering = async (req, res, next) => {
  try {
    const HodProfile = require('../models/HodProfile');
    const profile = await HodProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) throw new Error('HOD profile not found');

    const CourseOffering = require('../models/CourseOffering');
    const Semester = require('../models/Semester');
    
    const offering = await CourseOffering.findById(req.params.id).populate('courseId');
    if (!offering || !offering.courseId || offering.courseId.departmentId.toString() !== profile.departmentId.toString()) {
      throw new Error('Course offering not found or unauthorized');
    }

    if (offering.status !== 'Draft') {
      throw new Error(`Only Draft offerings can be published (current status: ${offering.status}).`);
    }

    if (!offering.lecturerId) {
      throw new Error('Cannot publish offering without an assigned lecturer.');
    }

    const semester = await Semester.findById(offering.semesterId).lean();
    if (!semester || semester.sessionId.toString() !== offering.sessionId.toString()) {
      throw new Error('Cannot publish offering because its semester does not match its academic session.');
    }

    offering.status = 'Published';
    await offering.save();

    const AuditService = require('../services/AuditService');
    await AuditService.log('PUBLISH_COURSE_OFFERING', 'CourseOffering', offering._id, req.user, { status: 'Draft' }, { status: 'Published' }, req.ip, 'System');

    res.redirect(`/hod/offerings?success=${encodeURIComponent(`${offering.courseId.code} offering published.`)}`);
  } catch (err) {
    res.redirect(`/hod/offerings?error=${encodeURIComponent(err.message)}`);
  }
};

exports.closeOffering = async (req, res, next) => {
  try {
    const HodProfile = require('../models/HodProfile');
    const profile = await HodProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) throw new Error('HOD profile not found');

    const CourseOffering = require('../models/CourseOffering');
    const offering = await CourseOffering.findById(req.params.id).populate('courseId');
    
    if (!offering || !offering.courseId || offering.courseId.departmentId.toString() !== profile.departmentId.toString()) {
      throw new Error('Course offering not found or unauthorized');
    }

    if (offering.status !== 'Published') {
      throw new Error(`Only Published offerings can be closed (current status: ${offering.status}).`);
    }

    offering.status = 'Closed';
    await offering.save();

    const AuditService = require('../services/AuditService');
    await AuditService.log('CLOSE_COURSE_OFFERING', 'CourseOffering', offering._id, req.user, { status: 'Published' }, { status: 'Closed' }, req.ip, 'System');

    res.redirect(`/hod/offerings?success=${encodeURIComponent(`${offering.courseId.code} offering closed.`)}`);
  } catch (err) {
    res.redirect(`/hod/offerings?error=${encodeURIComponent(err.message)}`);
  }
};

exports.reopenOffering = async (req, res, next) => {
  try {
    const HodProfile = require('../models/HodProfile');
    const profile = await HodProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) throw new Error('HOD profile not found');

    const CourseOffering = require('../models/CourseOffering');
    const Semester = require('../models/Semester');
    const offering = await CourseOffering.findById(req.params.id).populate('courseId');

    if (!offering || !offering.courseId || offering.courseId.departmentId.toString() !== profile.departmentId.toString()) {
      throw new Error('Course offering not found or unauthorized');
    }

    if (offering.status !== 'Closed') {
      throw new Error(`Only Closed offerings can be reopened (current status: ${offering.status}).`);
    }

    const targetStatus = req.body.targetStatus === 'Draft' ? 'Draft' : 'Published';

    if (targetStatus === 'Published') {
      if (!offering.lecturerId) {
        throw new Error('Cannot reopen as Published without an assigned lecturer. Move to Draft first to assign one.');
      }
      const semester = await Semester.findById(offering.semesterId).lean();
      if (!semester || semester.sessionId.toString() !== offering.sessionId.toString()) {
        throw new Error('Cannot reopen as Published because its semester does not match its academic session.');
      }
    }

    offering.status = targetStatus;
    await offering.save();

    const AuditService = require('../services/AuditService');
    await AuditService.log('REOPEN_COURSE_OFFERING', 'CourseOffering', offering._id, req.user, { status: 'Closed' }, { status: targetStatus }, req.ip, 'System');

    const label = targetStatus === 'Draft' ? 'moved back to Draft' : 'reopened and published';
    res.redirect(`/hod/offerings?success=${encodeURIComponent(`${offering.courseId.code} offering ${label}.`)}`);
  } catch (err) {
    res.redirect(`/hod/offerings?error=${encodeURIComponent(err.message)}`);
  }
};

exports.lookupLecturer = async (req, res, next) => {
  try {
    const { staffNumber } = req.query;
    if (!staffNumber) {
      return res.status(400).json({ success: false, message: 'Staff number is required' });
    }

    const LecturerAssignmentService = require('../services/LecturerAssignmentService');
    const lecturer = await LecturerAssignmentService.lookupLecturerByStaffNumber(staffNumber);

    if (!lecturer) {
      return res.status(404).json({ success: false, message: 'No lecturer found with that staff number.' });
    }

    res.json({ success: true, lecturer });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.assignLecturer = async (req, res, next) => {
  try {
    const HodProfile = require('../models/HodProfile');
    const profile = await HodProfile.findOne({ userId: req.user._id, isDeleted: false });
    if (!profile) throw new Error('HOD profile not found');

    const { lecturerId, overrideWorkload } = req.body;
    const forceOverride = overrideWorkload === 'on' || overrideWorkload === 'true';

    const CourseOffering = require('../models/CourseOffering');
    const offering = await CourseOffering.findById(req.params.id).populate('courseId');
    
    // Validate HOD owns the offering
    if (!offering || offering.courseId.departmentId.toString() !== profile.departmentId.toString()) {
      throw new Error('Course offering not found or unauthorized');
    }

    const LecturerAssignmentService = require('../services/LecturerAssignmentService');
    
    // Call the service (it throws errors if validation fails)
    await LecturerAssignmentService.assignLecturer(offering._id, lecturerId, req.user._id, forceOverride);

    res.redirect('/hod/offerings?success=Lecturer+assigned+successfully');
  } catch (err) {
    if (err.message.includes('WORKLOAD_WARNING')) {
      res.redirect(`/hod/offerings?error=${encodeURIComponent(err.message)}&workloadWarning=true&offeringId=${req.params.id}&lecturerId=${req.body.lecturerId}`);
    } else {
      res.redirect(`/hod/offerings?error=${encodeURIComponent(err.message)}`);
    }
  }
};

exports.getAnalytics = async (req, res, next) => {
  try {
    const HodProfile = require('../models/HodProfile');
    const profile = await HodProfile.findOne({ userId: req.user._id, isDeleted: false }).populate('departmentId').lean();

    const emptyPayload = {
      departmentName: '',
      passRate: 0,
      averageScore: 0,
      gradedCount: 0,
      pendingDraftCount: 0,
      totalStudents: 0,
      totalEnrollments: 0,
      activeCourses: 0,
      topCourse: { code: 'N/A', rate: 0, title: 'No graded data yet' },
      gradeDistribution: { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0 },
      courseStats: [],
      alerts: [],
      semesters: [],
      selectedScope: 'all',
      activeSemesterId: null
    };

    if (!profile || !profile.departmentId) {
      return res.render('hod/analytics', {
        ...emptyPayload,
        error: 'Your HOD profile is incomplete or not assigned to a department.'
      });
    }

    const Course = require('../models/Course');
    const CourseOffering = require('../models/CourseOffering');
    const Enrollment = require('../models/Enrollment');
    const Result = require('../models/Result');
    const StudentProfile = require('../models/StudentProfile');
    const Semester = require('../models/Semester');
    const SystemSetting = require('../models/SystemSetting');

    const deptId = profile.departmentId._id || profile.departmentId;
    const departmentName = profile.departmentId.name || '';

    const [courses, totalStudents, semesters, settings] = await Promise.all([
      Course.find({ departmentId: deptId, isDeleted: { $ne: true } }).lean(),
      StudentProfile.countDocuments({ departmentId: deptId, isDeleted: { $ne: true } }),
      Semester.find().populate('sessionId', 'name').sort({ createdAt: -1 }).lean(),
      SystemSetting.findOne().lean()
    ]);

    const courseIds = courses.map(c => c._id);
    const activeSemesterId = settings && settings.currentSemester ? settings.currentSemester.toString() : null;
    const selectedScope = String(req.query.scope || 'all');

    const offeringQuery = { courseId: { $in: courseIds }, isDeleted: { $ne: true } };
    if (selectedScope === 'current' && activeSemesterId) {
      offeringQuery.semesterId = activeSemesterId;
    } else if (selectedScope !== 'all' && selectedScope !== 'current' && /^[0-9a-fA-F]{24}$/.test(selectedScope)) {
      offeringQuery.semesterId = selectedScope;
    }

    const offerings = await CourseOffering.find(offeringQuery)
      .populate('courseId')
      .populate('sessionId', 'name')
      .populate('semesterId', 'name')
      .lean();
    const validOfferings = offerings.filter(o => o.courseId);
    const offeringIds = validOfferings.map(o => o._id);

    const enrollments = offeringIds.length
      ? await Enrollment.find({ courseOfferingId: { $in: offeringIds } }).lean()
      : [];
    const enrollmentMap = new Map(enrollments.map(e => [e._id.toString(), e]));
    const enrollmentIds = enrollments.map(e => e._id);

    const results = enrollmentIds.length
      ? await Result.find({ enrollmentId: { $in: enrollmentIds } }).lean()
      : [];

    // Overall graded vs draft results
    const gradedResults = results.filter(r => r.status !== 'Draft');
    const pendingDraftCount = results.filter(r => r.status === 'Draft').length;
    const passedResults = gradedResults.filter(r => r.isPass);
    const passRate = gradedResults.length
      ? Math.round((passedResults.length / gradedResults.length) * 100)
      : 0;
    const averageScore = gradedResults.length
      ? parseFloat((gradedResults.reduce((sum, r) => sum + (Number(r.finalScore) || 0), 0) / gradedResults.length).toFixed(1))
      : 0;

    // Grade Distribution (NUC A–F)
    const gradeDistribution = { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0 };
    gradedResults.forEach(r => {
      const letter = String(r.letterGrade || 'F').toUpperCase();
      if (Object.prototype.hasOwnProperty.call(gradeDistribution, letter)) {
        gradeDistribution[letter]++;
      } else {
        gradeDistribution.F++;
      }
    });

    // Active Courses
    const activeCourses = courses.filter(c => c.status !== 'Archived').length;

    // Per-course offering stats
    const offeringStats = {};
    validOfferings.forEach(o => {
      offeringStats[o._id.toString()] = {
        code: o.courseId.code,
        title: o.courseId.title,
        level: o.courseId.level,
        term: `${o.sessionId ? o.sessionId.name : 'N/A'} - ${o.semesterId ? o.semesterId.name : 'N/A'}`,
        status: o.status,
        enrolled: 0,
        total: 0,
        passed: 0,
        scoreSum: 0,
        gpSum: 0
      };
    });

    enrollments.forEach(e => {
      const stat = offeringStats[e.courseOfferingId.toString()];
      if (stat) stat.enrolled++;
    });

    gradedResults.forEach(r => {
      const enr = enrollmentMap.get(r.enrollmentId.toString());
      if (!enr) return;
      const stat = offeringStats[enr.courseOfferingId.toString()];
      if (stat) {
        stat.total++;
        if (r.isPass) stat.passed++;
        stat.scoreSum += Number(r.finalScore) || 0;
        stat.gpSum += Number(r.gradePoint) || 0;
      }
    });

    let topCourse = { code: 'N/A', rate: 0, title: 'No graded data yet' };
    const alerts = [];
    const courseStats = Object.values(offeringStats).map(stat => {
      const rate = stat.total > 0 ? Math.round((stat.passed / stat.total) * 100) : 0;
      const avgScore = stat.total > 0 ? parseFloat((stat.scoreSum / stat.total).toFixed(1)) : 0;
      const avgGP = stat.total > 0 ? parseFloat((stat.gpSum / stat.total).toFixed(2)) : 0;

      if (stat.total > 0 && rate >= topCourse.rate) {
        topCourse = { code: stat.code, rate, title: stat.title };
      }
      if (stat.total > 0 && rate < 50) {
        alerts.push({
          title: `${stat.code} Pass Rate Alert`,
          severity: 'text-danger',
          message: `${100 - rate}% of graded students failed (${stat.term}). Review assessment methods.`
        });
      }
      if (stat.status === 'Closed' && stat.total === 0 && stat.enrolled > 0) {
        alerts.push({
          title: `Missing Grades - ${stat.code}`,
          severity: 'text-warning',
          message: `Offering is closed with ${stat.enrolled} enrolled student(s) but no submitted grades.`
        });
      }

      return {
        code: stat.code,
        title: stat.title,
        level: stat.level,
        term: stat.term,
        status: stat.status,
        enrolled: stat.enrolled,
        graded: stat.total,
        passRate: rate,
        avgScore,
        avgGP
      };
    }).sort((a, b) => b.graded - a.graded || b.passRate - a.passRate);

    if (pendingDraftCount > 0) {
      alerts.push({
        title: `${pendingDraftCount} Unsubmitted Draft Result${pendingDraftCount === 1 ? '' : 's'}`,
        severity: 'text-warning',
        message: 'Draft results exist and have not yet been submitted by lecturers for HOD review.'
      });
    }

    if (alerts.length === 0) {
      alerts.push({
        title: 'All Good',
        severity: 'text-success',
        message: 'No immediate departmental actions required.'
      });
    }

    res.render('hod/analytics', {
      title: 'Analytics',
      path: '/hod/analytics',
      departmentName,
      passRate,
      averageScore,
      gradedCount: gradedResults.length,
      pendingDraftCount,
      totalStudents,
      totalEnrollments: enrollments.length,
      activeCourses,
      topCourse,
      gradeDistribution,
      courseStats,
      alerts,
      semesters,
      selectedScope,
      activeSemesterId
    });
  } catch (err) {
    next(err);
  }
};
