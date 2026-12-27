const mongoose = require('mongoose');
const Enrollment = require('../models/Enrollment');
const CourseOffering = require('../models/CourseOffering');
const Course = require('../models/Course');
const Department = require('../models/Department');
const AcademicSession = require('../models/AcademicSession');
const Semester = require('../models/Semester');
const Result = require('../models/Result');
const SystemSetting = require('../models/SystemSetting');
const AuditLog = require('../models/AuditLog');
const StudentProfile = require('../models/StudentProfile');

class RegistrationService {
  /**
   * Log an action to the AuditLog
   */
  static async logAction(userId, action, resource, resourceId, previousState, newState) {
    await AuditLog.create({
      userId,
      action,
      resource,
      resourceId,
      previousState,
      newState
    });
  }

  /**
   * Register a student for a single course offering
   */
  static async registerStudent(studentId, courseOfferingId, coordinatorId) {
    const student = await StudentProfile.findById(studentId);
    if (!student) throw new Error('Student not found');

    const offering = await CourseOffering.findById(courseOfferingId).populate('courseId');
    if (!offering) throw new Error('Course offering not found');

    // Rule 1: Must belong to student's department
    if (!offering.courseId || !offering.courseId.departmentId || !student.departmentId ||
        offering.courseId.departmentId.toString() !== student.departmentId.toString()) {
      throw new Error('Course does not belong to the student\'s department');
    }

    // Rule 2: Offering must be published
    if (offering.status !== 'Published') {
      throw new Error('Course offering is not published');
    }

    // Rule 3: Must be active session/semester
    const settings = await SystemSetting.findOne();
    if (!settings || !settings.currentAcademicSession || !settings.currentSemester) {
      throw new Error('Current academic session and semester are not configured');
    }
    
    if (!offering.sessionId || !offering.semesterId ||
        offering.sessionId.toString() !== settings.currentAcademicSession.toString() || 
        offering.semesterId.toString() !== settings.currentSemester.toString()) {
      throw new Error('Course offering does not belong to the current active session and semester');
    }

    // Rule 4: Duplicate registration prevention
    const existingEnrollment = await Enrollment.findOne({ studentId, courseOfferingId });
    if (existingEnrollment) {
      throw new Error('Student is already registered for this course offering');
    }

    // Rule 5: Credit limit validation
    const currentEnrollments = await Enrollment.find({
      studentId,
      status: 'Enrolled'
    }).populate({
      path: 'courseOfferingId',
      populate: { path: 'courseId' }
    });

    let currentCredits = 0;
    for (const enr of currentEnrollments) {
      if (!enr.courseOfferingId || !enr.courseOfferingId.courseId) continue;
      if (enr.courseOfferingId.sessionId.toString() === settings.currentAcademicSession.toString() &&
          enr.courseOfferingId.semesterId.toString() === settings.currentSemester.toString()) {
        currentCredits += enr.courseOfferingId.courseId.creditUnits;
      }
    }

    if (currentCredits + offering.courseId.creditUnits > settings.maxCreditLoad) {
      throw new Error(`Registration rejected. Maximum credit load of ${settings.maxCreditLoad} exceeded.`);
    }

    // Rule 6: Previously passed course check
    // We check all previous enrollments for this specific Course ID
    const pastEnrollments = await Enrollment.find({ studentId }).populate('courseOfferingId');
    for (const enr of pastEnrollments) {
      if (enr.courseOfferingId && enr.courseOfferingId.courseId && enr.courseOfferingId.courseId.toString() === offering.courseId._id.toString()) {
        const result = await Result.findOne({ enrollmentId: enr._id, isPass: true });
        if (result) {
          throw new Error('Student has already passed this course');
        }
      }
    }

    // Execute registration
    const enrollment = new Enrollment({
      studentId,
      courseOfferingId,
      status: 'Enrolled'
    });
    
    await enrollment.save();
    
    // Update enrollment count on offering
    await CourseOffering.findByIdAndUpdate(courseOfferingId, { $inc: { enrollmentCount: 1 } });

    await this.logAction(coordinatorId, 'REGISTER_COURSE', 'Enrollment', enrollment._id, null, { courseOfferingId });

    return enrollment;
  }

  /**
   * Remove a registered course
   */
  static async removeRegistration(studentId, courseOfferingId, coordinatorId) {
    const enrollment = await Enrollment.findOne({ studentId, courseOfferingId, status: 'Enrolled' });
    if (!enrollment) throw new Error('Active registration not found');

    await Enrollment.findByIdAndDelete(enrollment._id);

    // Update enrollment count
    await CourseOffering.findByIdAndUpdate(courseOfferingId, { $inc: { enrollmentCount: -1 } });

    await this.logAction(coordinatorId, 'REMOVE_COURSE', 'Enrollment', enrollment._id, { courseOfferingId }, null);
  }

  /**
   * Fetch published recommended course offerings for a level/department in the active session & semester
   */
  static async getRecommendedOfferings(level, departmentId, sessionId, semesterId) {
    const parsedLevel = parseInt(level, 10);
    if (Number.isNaN(parsedLevel)) {
      throw new Error('A valid cohort level is required');
    }

    if (!sessionId || !semesterId || !departmentId) {
      throw new Error('Academic session, semester, and department are required for course registration');
    }

    const recommendedOfferings = await CourseOffering.find({
      sessionId,
      semesterId,
      status: 'Published',
      isDeleted: { $ne: true }
    }).populate('courseId');

    return recommendedOfferings.filter(off =>
      off.courseId &&
      off.courseId.isDeleted !== true &&
      off.courseId.status !== 'Archived' &&
      off.courseId.departmentId &&
      Number(off.courseId.level) === parsedLevel &&
      off.courseId.departmentId.toString() === departmentId.toString()
    );
  }

  /**
   * Explain clearly why no published offerings matched a cohort registration query
   */
  static async diagnoseMissingOfferings(level, departmentId, sessionId, semesterId) {
    const [dept, activeSession, activeSemester, levelCourses, deptCourses] = await Promise.all([
      Department.findById(departmentId).lean(),
      AcademicSession.findById(sessionId).lean(),
      Semester.findById(semesterId).lean(),
      Course.find({ departmentId, level, isDeleted: { $ne: true }, status: { $ne: 'Archived' } }).lean(),
      Course.find({ departmentId, isDeleted: { $ne: true }, status: { $ne: 'Archived' } }).lean()
    ]);

    const deptLabel = dept ? `${dept.name} (${dept.code})` : 'your department';
    const activeLabel = `${activeSession ? activeSession.name : sessionId} - ${activeSemester ? activeSemester.name : semesterId}`;

    if (levelCourses.length === 0) {
      const availableLevels = [...new Set(deptCourses.map(c => c.level))].sort((a, b) => a - b);
      const levelHint = availableLevels.length > 0
        ? ` Existing active courses in ${deptLabel} are for level(s): ${availableLevels.join(', ')}.`
        : '';
      return `No active courses exist for ${level} Level in ${deptLabel}.${levelHint} Ask the HOD to create courses and publish offerings for ${activeLabel}.`;
    }

    const levelCourseIds = levelCourses.map(c => c._id);
    const activeTermOfferings = await CourseOffering.find({
      courseId: { $in: levelCourseIds },
      sessionId,
      semesterId,
      isDeleted: { $ne: true }
    }).lean();

    if (activeTermOfferings.length > 0) {
      const draftCount = activeTermOfferings.filter(o => o.status === 'Draft').length;
      const closedCount = activeTermOfferings.filter(o => o.status === 'Closed').length;
      const details = [];
      if (draftCount > 0) details.push(`${draftCount} Draft`);
      if (closedCount > 0) details.push(`${closedCount} Closed`);
      return `Found ${activeTermOfferings.length} offering(s) for ${level} Level in ${deptLabel} for ${activeLabel}, but none are Published (${details.join(', ') || 'non-published status'}). Ask the HOD to publish them on Course Offerings.`;
    }

    const otherTermOfferings = await CourseOffering.find({
      courseId: { $in: levelCourseIds },
      status: 'Published',
      isDeleted: { $ne: true }
    }).populate('sessionId semesterId').lean();

    if (otherTermOfferings.length > 0) {
      const sample = otherTermOfferings[0];
      const sampleTerm = `${sample.sessionId ? sample.sessionId.name : 'Unknown Session'} - ${sample.semesterId ? sample.semesterId.name : 'Unknown Semester'}`;
      return `Found ${otherTermOfferings.length} published offering(s) for ${level} Level in ${deptLabel}, but they belong to a different session/semester (e.g. ${sampleTerm}) instead of the active term (${activeLabel}). Check Admin Settings or offering session/semester.`;
    }

    return `Found ${levelCourses.length} course(s) for ${level} Level in ${deptLabel}, but no course offerings have been created for ${activeLabel} yet. Ask the HOD to create and publish offerings.`;
  }

  /**
   * Apply recommended registration to a single student
   */
  static async applyRecommendedRegistration(studentId, level, departmentId, sessionId, semesterId, coordinatorId, preloadedOfferings = null) {
    const validOfferings = preloadedOfferings
      || await this.getRecommendedOfferings(level, departmentId, sessionId, semesterId);

    const successfulRegistrations = [];
    const alreadyEnrolled = [];
    const errors = [];

    for (const offering of validOfferings) {
      try {
        await this.registerStudent(studentId, offering._id, coordinatorId);
        successfulRegistrations.push(offering.courseId.code);
      } catch (err) {
        if (err.message === 'Student is already registered for this course offering') {
          alreadyEnrolled.push(offering.courseId.code);
        } else {
          errors.push(`${offering.courseId.code}: ${err.message}`);
        }
      }
    }

    return { successfulRegistrations, alreadyEnrolled, errors };
  }

  /**
   * Apply recommended registration to an entire cohort
   */
  static async applyCohortRegistration(level, departmentId, sessionId, semesterId, coordinatorId) {
    const parsedLevel = parseInt(level, 10);
    if (Number.isNaN(parsedLevel)) {
      throw new Error('A valid cohort level is required');
    }

    if (!departmentId || !sessionId || !semesterId) {
      throw new Error('Academic session, semester, and department are required for cohort registration');
    }

    const validOfferings = await this.getRecommendedOfferings(parsedLevel, departmentId, sessionId, semesterId);
    if (validOfferings.length === 0) {
      const reason = await this.diagnoseMissingOfferings(parsedLevel, departmentId, sessionId, semesterId);
      throw new Error(reason);
    }

    const studentDocs = await StudentProfile.find({
      level: parsedLevel,
      departmentId,
      isDeleted: false
    }).populate('userId', 'loginIdentifier firstName lastName isDeleted');

    const students = studentDocs.filter(s => s.userId && !s.userId.isDeleted);
    if (students.length === 0) {
      throw new Error(`No active students found in ${parsedLevel} Level for your department.`);
    }

    let successCount = 0;
    let alreadyEnrolledCount = 0;
    let failedCount = 0;
    let totalEnrollments = 0;
    const errors = [];

    for (const student of students) {
      const studentLabel = student.userId.loginIdentifier
        || `${student.userId.firstName || ''} ${student.userId.lastName || ''}`.trim()
        || student._id.toString();

      try {
        const res = await this.applyRecommendedRegistration(
          student._id,
          parsedLevel,
          departmentId,
          sessionId,
          semesterId,
          coordinatorId,
          validOfferings
        );

        totalEnrollments += res.successfulRegistrations.length;

        if (res.successfulRegistrations.length > 0) {
          successCount++;
        } else if (res.errors.length === 0 && res.alreadyEnrolled.length > 0) {
          alreadyEnrolledCount++;
        } else if (res.errors.length > 0) {
          failedCount++;
        }

        if (res.errors.length > 0) {
          errors.push(`${studentLabel} (${res.errors.join('; ')})`);
        }
      } catch (err) {
        failedCount++;
        errors.push(`${studentLabel}: ${err.message}`);
      }
    }

    return {
      studentsProcessed: students.length,
      offeringsFound: validOfferings.length,
      successCount,
      alreadyEnrolledCount,
      failedCount,
      totalEnrollments,
      errors
    };
  }
}

module.exports = RegistrationService;
