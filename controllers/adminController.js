const DashboardSnapshot = require('../models/DashboardSnapshot');
const SystemSetting = require('../models/SystemSetting');
const Department = require('../models/Department');
const User = require('../models/User');
const Course = require('../models/Course');
const UserService = require('../services/UserService');
const ResponseHandler = require('../utils/responseHandler');
const mongoose = require('mongoose');

exports.getDashboard = async (req, res, next) => {
  try {
    const AuditLog = require('../models/AuditLog');
    
    const [totalStudents, activeLecturers, totalHods, totalAdmins, totalDepartments, recentLogs] = await Promise.all([
      User.countDocuments({ role: 'Student', isDeleted: { $ne: true } }),
      User.countDocuments({ role: 'Lecturer', isDeleted: { $ne: true } }),
      User.countDocuments({ role: 'HOD', isDeleted: { $ne: true } }),
      User.countDocuments({ role: 'Admin', isDeleted: { $ne: true } }),
      Department.countDocuments({ isDeleted: { $ne: true } }),
      AuditLog.find()
        .populate('userId', 'loginIdentifier firstName lastName')
        .sort({ createdAt: -1 })
        .limit(50)
        .lean()
    ]);

    const data = {
      totalStudents,
      activeLecturers,
      totalHods,
      totalAdmins,
      totalDepartments,
      recentLogs
    };

    if (req.xhr || req.headers.accept.indexOf('json') > -1) {
      return ResponseHandler.success(res, data);
    }
    res.render('admin/dashboard', data);
  } catch (err) {
    next(err);
  }
};

exports.getSettings = async (req, res, next) => {
  try {
    const settings = await SystemSetting.findOne().populate('currentAcademicSession currentSemester activeGradeScale activeClassificationScheme').lean();
    
    const AcademicSession = require('../models/AcademicSession');
    const Semester = require('../models/Semester');
    const GradeScale = require('../models/GradeScale');
    const Classification = require('../models/Classification');

    const [academicSessions, semesters, gradeScales, classifications] = await Promise.all([
      AcademicSession.find().sort({ createdAt: -1 }).lean(),
      Semester.find().populate('sessionId').sort({ createdAt: -1 }).lean(),
      GradeScale.find().lean(),
      Classification.find().lean()
    ]);

    if (req.xhr || req.headers.accept.indexOf('json') > -1) {
      return ResponseHandler.success(res, { settings, academicSessions, semesters, gradeScales, classifications });
    }
    res.render('admin/settings', { settings, academicSessions, semesters, gradeScales, classifications, success: req.query.success, error: req.query.error });
  } catch (err) {
    next(err);
  }
};

exports.putSettings = async (req, res, next) => {
  try {
    if (req.body.allowedEmailDomains) {
      req.body.allowedEmailDomains = req.body.allowedEmailDomains.split(',').map(d => d.trim()).filter(d => d);
    }
    
    const updateData = { ...req.body };
    // Handle falsy inputs (e.g. Empty dropdown selections)
    if (!updateData.currentAcademicSession) updateData.currentAcademicSession = null;
    if (!updateData.currentSemester) updateData.currentSemester = null;
    if (!updateData.activeGradeScale) updateData.activeGradeScale = null;

    if (updateData.currentSemester) {
      const Semester = require('../models/Semester');
      const semester = await Semester.findById(updateData.currentSemester);
      if (!semester) {
        throw new Error('Selected Semester was not found.');
      }
      if (!updateData.currentAcademicSession) {
        updateData.currentAcademicSession = semester.sessionId;
      } else if (semester.sessionId.toString() !== updateData.currentAcademicSession.toString()) {
        throw new Error('Selected Semester does not belong to the selected Academic Session.');
      }
    }

    let settings = await SystemSetting.findOne();
    if (!settings) {
      settings = new SystemSetting(updateData);
    } else {
      Object.assign(settings, updateData);
    }
    await settings.save();

    const eventBus = require('../utils/eventBus');
    eventBus.emit('config.updated', { settings });

    if (req.xhr || req.headers.accept.indexOf('json') > -1) {
      return ResponseHandler.success(res, settings, 'Settings updated successfully');
    }
    res.redirect('/admin/settings?success=true');
  } catch (err) {
    if (req.xhr || req.headers.accept.indexOf('json') > -1) {
      return next(err);
    }
    res.redirect(`/admin/settings?error=${encodeURIComponent(err.message)}`);
  }
};

exports.getDepartments = async (req, res, next) => {
  try {
    const departments = await Department.find().lean();
    if (req.xhr || req.headers.accept.indexOf('json') > -1) {
      return ResponseHandler.success(res, departments);
    }
    res.render('admin/departments', { departments, success: req.query.success, error: req.query.error });
  } catch (err) {
    next(err);
  }
};

exports.createDepartment = async (req, res, next) => {
  try {
    const { name, code } = req.body;
    const department = new Department({ name, code });
    await department.save();
    
    if (req.xhr || req.headers.accept.indexOf('json') > -1) {
      return ResponseHandler.success(res, department, 'Department created successfully');
    }
    res.redirect('/admin/departments?success=true');
  } catch (err) {
    if (req.xhr || req.headers.accept.indexOf('json') > -1) {
      return next(err);
    }
    res.redirect(`/admin/departments?error=${encodeURIComponent(err.message)}`);
  }
};

exports.updateDepartment = async (req, res, next) => {
  try {
    const { name, code } = req.body;
    const department = await Department.findById(req.params.id);
    if (!department) throw new Error('Department not found');

    department.name = name;
    department.code = code;
    await department.save();

    res.redirect('/admin/departments?success=true');
  } catch (err) {
    res.redirect(`/admin/departments?error=${encodeURIComponent(err.message)}`);
  }
};

exports.toggleUserStatus = async (req, res, next) => {
  try {
    const User = require('../models/User');
    const user = await User.findById(req.params.id);
    if (!user) {
      throw new Error('User not found');
    }
    user.isDeleted = !user.isDeleted;
    await user.save();
    res.redirect('/admin/users?success=true');
  } catch (err) {
    res.redirect(`/admin/users?error=${encodeURIComponent(err.message)}`);
  }
};

exports.postBulkUserAction = async (req, res, next) => {
  try {
    const { action, userIds } = req.body;
    const User = require('../models/User');
    
    const isDeleted = action === 'delete';
    
    await User.updateMany(
      { _id: { $in: userIds } },
      { $set: { isDeleted: isDeleted } }
    );
    
    res.redirect(`/admin/users?success=${userIds.length}+users+successfully+${action}d`);
  } catch (err) {
    res.redirect(`/admin/users?error=${encodeURIComponent(err.message)}`);
  }
};

exports.postBulkCourseAction = async (req, res, next) => {
  try {
    const { action, courseIds } = req.body;
    const Course = require('../models/Course');
    
    const isDeleted = action === 'delete';
    
    await Course.updateMany(
      { _id: { $in: courseIds } },
      { $set: { isDeleted: isDeleted } }
    );
    
    res.redirect(`/admin/settings?success=${courseIds.length}+courses+successfully+${action}d`);
  } catch (err) {
    res.redirect(`/admin/settings?error=${encodeURIComponent(err.message)}`);
  }
};

exports.toggleDepartmentStatus = async (req, res, next) => {
  try {
    const department = await Department.findById(req.params.id);
    if (!department) throw new Error('Department not found');

    department.isDeleted = !department.isDeleted;
    if (department.isDeleted) {
      department.deletedAt = new Date();
    } else {
      department.deletedAt = null;
    }
    await department.save();

    res.redirect('/admin/departments?success=true');
  } catch (err) {
    res.redirect(`/admin/departments?error=${encodeURIComponent(err.message)}`);
  }
};

exports.getUsers = async (req, res, next) => {
  try {
    const users = await User.find().lean();
    const departments = await Department.find({ isDeleted: false }).lean();
    
    const StudentProfile = require('../models/StudentProfile');
    const LecturerProfile = require('../models/LecturerProfile');
    const HodProfile = require('../models/HodProfile');

    const [students, lecturers, hods] = await Promise.all([
      StudentProfile.find().lean(),
      LecturerProfile.find().lean(),
      HodProfile.find().lean()
    ]);

    users.forEach(user => {
      if (user.role === 'Student') user.profile = students.find(s => s.userId.toString() === user._id.toString());
      if (user.role === 'Lecturer') user.profile = lecturers.find(s => s.userId.toString() === user._id.toString());
      if (user.role === 'HOD') user.profile = hods.find(s => s.userId.toString() === user._id.toString());
    });

    if (req.xhr || req.headers.accept.indexOf('json') > -1) {
      return ResponseHandler.success(res, users);
    }
    res.render('admin/users', { users, departments, success: req.query.success, error: req.query.error });
  } catch (err) {
    next(err);
  }
};

exports.createUser = async (req, res, next) => {
  try {
    const { loginIdentifier, loginType, password, role, firstName, lastName, ...profileData } = req.body;
    
    if (role === 'Admin') {
      throw new Error('Admins are not allowed to create other Admin accounts.');
    }
    if (role === 'Student') {
      throw new Error('Students can only be registered by a Head of Department.');
    }
    if (role === 'Lecturer') {
      throw new Error('Lecturers must initiate their own onboarding via the self-service portal.');
    }
    
    const emailToSend = req.body.email || (loginType === 'INSTITUTIONAL_EMAIL' ? loginIdentifier : null);

    const user = await UserService.createUser(
      { loginIdentifier, loginType, password, firstName, lastName, ...(emailToSend ? { email: emailToSend } : {}) },
      profileData || {},
      role
    );

    if (role === 'HOD' && emailToSend) {
      const mailer = require('../utils/mailer');
      try {
        await mailer.sendMail(
          emailToSend,
          'WAPTS HOD Account Created',
          `Welcome to WAPTS. Your Head of Department account has been created.\nUsername: ${loginIdentifier}\nTemporary Password: ${password}\nPlease login to change your password.`
        );
      } catch (mailErr) {
        console.error('Failed to send HOD welcome email:', mailErr);
      }
    }
    if (req.xhr || (req.headers.accept && req.headers.accept.indexOf('json') > -1)) {
      return ResponseHandler.success(res, user, 'User created successfully');
    }
    res.redirect('/admin/users?success=true');
  } catch (err) {
    if (req.xhr || (req.headers.accept && req.headers.accept.indexOf('json') > -1)) {
      return next(err);
    }
    res.redirect(`/admin/users?error=${encodeURIComponent(err.message)}`);
  }
};

exports.updateUser = async (req, res, next) => {
  try {
    const { firstName, lastName, loginIdentifier, role, profile_departmentId, profile_level, profile_admissionYear, profile_appointmentDate } = req.body;
    const user = await User.findById(req.params.id);
    if (!user) throw new Error('User not found');

    const StudentProfile = require('../models/StudentProfile');
    const LecturerProfile = require('../models/LecturerProfile');
    const HodProfile = require('../models/HodProfile');

    const previousRole = user.role;
    const nextRole = (role && ['Admin', 'HOD', 'Lecturer', 'Student'].includes(role)) ? role : previousRole;

    // If promoting/updating to HOD for a department, ensure no active HOD holds it
    // and clean up any stale HodProfile left behind by a previously demoted user.
    if (nextRole === 'HOD' && profile_departmentId) {
      const existingHod = await HodProfile.findOne({ departmentId: profile_departmentId, userId: { $ne: user._id } });
      if (existingHod) {
        const existingHodUser = await User.findById(existingHod.userId);
        if (existingHodUser && existingHodUser.role === 'HOD' && !existingHodUser.isDeleted) {
          throw new Error('This department already has an active HOD. Please demote the current HOD first.');
        }
        await HodProfile.deleteOne({ _id: existingHod._id });
      }
    }

    user.firstName = firstName;
    user.lastName = lastName;
    user.loginIdentifier = loginIdentifier;
    user.role = nextRole;
    await user.save();

    // Remove the old HodProfile when demoting/changing a user away from HOD
    if (previousRole === 'HOD' && nextRole !== 'HOD') {
      await HodProfile.deleteOne({ userId: user._id });
    }

    let profileUpdate = {};
    if (profile_departmentId) profileUpdate.departmentId = profile_departmentId;

    if (user.role === 'Student') {
      if (profile_level) profileUpdate.level = profile_level;
      if (profile_admissionYear) profileUpdate.admissionYear = profile_admissionYear;
      if (Object.keys(profileUpdate).length > 0) {
        await StudentProfile.findOneAndUpdate({ userId: user._id }, { $set: profileUpdate }, { upsert: true, new: true, runValidators: true });
      }
    } else if (user.role === 'Lecturer') {
      if (Object.keys(profileUpdate).length > 0) {
        await LecturerProfile.findOneAndUpdate({ userId: user._id }, { $set: profileUpdate }, { upsert: true, new: true, runValidators: true });
      }
    } else if (user.role === 'HOD') {
      if (profile_appointmentDate) profileUpdate.appointmentDate = profile_appointmentDate;
      if (Object.keys(profileUpdate).length > 0) {
        const existingOwnHod = await HodProfile.findOne({ userId: user._id });
        if (!existingOwnHod && !profileUpdate.appointmentDate) {
          profileUpdate.appointmentDate = new Date();
        }
        await HodProfile.findOneAndUpdate({ userId: user._id }, { $set: profileUpdate }, { upsert: true, new: true, runValidators: true });
      }
    }

    res.redirect('/admin/users?success=true');
  } catch (err) {
    res.redirect(`/admin/users?error=${encodeURIComponent(err.message)}`);
  }
};

exports.toggleUserStatus = async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) throw new Error('User not found');
    user.isDeleted = !user.isDeleted;
    await user.save();
    
    const update = { isDeleted: user.isDeleted };
    const StudentProfile = require('../models/StudentProfile');
    const LecturerProfile = require('../models/LecturerProfile');
    const HodProfile = require('../models/HodProfile');
    
    if (user.role === 'Student') await StudentProfile.updateOne({ userId: user._id }, update);
    else if (user.role === 'Lecturer') await LecturerProfile.updateOne({ userId: user._id }, update);
    else if (user.role === 'HOD') await HodProfile.updateOne({ userId: user._id }, update);
    
    res.redirect('/admin/users?success=true');
  } catch(err) {
    res.redirect(`/admin/users?error=${encodeURIComponent(err.message)}`);
  }
};

// Course methods removed. Now handled by HOD.

exports.getCalendar = async (req, res, next) => {
  try {
    const AcademicSession = require('../models/AcademicSession');
    const Semester = require('../models/Semester');
    
    const sessions = await AcademicSession.find().sort({ createdAt: -1 }).lean();
    const semesters = await Semester.find().populate('sessionId').sort({ createdAt: -1 }).lean();
    
    res.render('admin/calendar', { sessions, semesters, success: req.query.success, error: req.query.error });
  } catch (err) {
    next(err);
  }
};

exports.getGrades = async (req, res, next) => {
  try {
    const GradeScale = require('../models/GradeScale');
    const DegreeClass = require('../models/DegreeClass');
    const { DEFAULT_GRADE_SCALE, DEFAULT_DEGREE_CLASS } = require('../config/gradeScale');

    let gradeScales = await GradeScale.find().lean();
    let classifications = await DegreeClass.find().lean();

    if (!gradeScales.length) {
      gradeScales = [DEFAULT_GRADE_SCALE];
    }
    if (!classifications.length) {
      classifications = [DEFAULT_DEGREE_CLASS];
    }

    res.render('admin/grades', { gradeScales, classifications, success: req.query.success, error: req.query.error });
  } catch (err) {
    next(err);
  }
};

exports.createSession = async (req, res, next) => {
  try {
    const AcademicSession = require('../models/AcademicSession');
    const { name, status } = req.body;
    const session = new AcademicSession({ name, status });
    await session.save();
    
    if (req.xhr || req.headers.accept.indexOf('json') > -1) {
      return ResponseHandler.success(res, session, 'Session created successfully');
    }
    res.redirect('/admin/calendar?success=true');
  } catch (err) {
    if (req.xhr || req.headers.accept.indexOf('json') > -1) {
      return next(err);
    }
    res.redirect(`/admin/calendar?error=${encodeURIComponent(err.message)}`);
  }
};

exports.createSemester = async (req, res, next) => {
  try {
    const AcademicSession = require('../models/AcademicSession');
    const Semester = require('../models/Semester');
    const { sessionId, name, isActive } = req.body;
    const trimmedName = (name || '').trim();
    if (!trimmedName) throw new Error('Semester name is required.');

    const session = await AcademicSession.findById(sessionId).lean();
    if (!session) throw new Error('Selected academic session was not found.');

    const duplicate = await Semester.findOne({
      sessionId,
      name: { $regex: new RegExp(`^${trimmedName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }
    }).lean();
    if (duplicate) {
      throw new Error(`Semester "${trimmedName}" already exists in session ${session.name}.`);
    }

    const semester = new Semester({ 
      sessionId, 
      name: trimmedName, 
      isActive: isActive === 'true' || isActive === 'on' 
    });
    await semester.save();
    
    if (req.xhr || (req.headers.accept && req.headers.accept.indexOf('json') > -1)) {
      return ResponseHandler.success(res, semester, 'Semester created successfully');
    }
    res.redirect('/admin/calendar?success=true');
  } catch (err) {
    if (req.xhr || (req.headers.accept && req.headers.accept.indexOf('json') > -1)) {
      return next(err);
    }
    res.redirect(`/admin/calendar?error=${encodeURIComponent(err.message)}`);
  }
};

exports.updateSession = async (req, res, next) => {
  try {
    const AcademicSession = require('../models/AcademicSession');
    const { name, status } = req.body;
    const session = await AcademicSession.findById(req.params.id);
    if (!session) throw new Error('Session not found');
    
    session.name = name;
    session.status = status;
    await session.save();
    
    res.redirect('/admin/calendar?success=true');
  } catch (err) {
    res.redirect(`/admin/calendar?error=${encodeURIComponent(err.message)}`);
  }
};

exports.updateSemester = async (req, res, next) => {
  try {
    const AcademicSession = require('../models/AcademicSession');
    const Semester = require('../models/Semester');
    const { sessionId, name, isActive } = req.body;
    const trimmedName = (name || '').trim();
    if (!trimmedName) throw new Error('Semester name is required.');

    const semester = await Semester.findById(req.params.id);
    if (!semester) throw new Error('Semester not found');

    const session = await AcademicSession.findById(sessionId).lean();
    if (!session) throw new Error('Selected academic session was not found.');

    const duplicate = await Semester.findOne({
      _id: { $ne: semester._id },
      sessionId,
      name: { $regex: new RegExp(`^${trimmedName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }
    }).lean();
    if (duplicate) {
      throw new Error(`Semester "${trimmedName}" already exists in session ${session.name}.`);
    }
    
    semester.sessionId = sessionId;
    semester.name = trimmedName;
    semester.isActive = isActive === 'true' || isActive === 'on';
    
    await semester.save();
    
    res.redirect('/admin/calendar?success=true');
  } catch (err) {
    res.redirect(`/admin/calendar?error=${encodeURIComponent(err.message)}`);
  }
};
