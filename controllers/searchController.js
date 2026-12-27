const User = require('../models/User');
const Department = require('../models/Department');
const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const AcademicSession = require('../models/AcademicSession');
const Semester = require('../models/Semester');
const HodProfile = require('../models/HodProfile');
const LecturerProfile = require('../models/LecturerProfile');
const StudentProfile = require('../models/StudentProfile');
const LecturerRequest = require('../models/LecturerRequest');
const Assessment = require('../models/Assessment');
const Enrollment = require('../models/Enrollment');
const Result = require('../models/Result');
const SystemSetting = require('../models/SystemSetting');
const ResponseHandler = require('../utils/responseHandler');

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildNameOrQuery(regex, extraFields = []) {
  return {
    $or: [
      { firstName: regex },
      { lastName: regex },
      { loginIdentifier: regex },
      { email: regex },
      ...extraFields
    ]
  };
}

async function searchAdmin(regex, limit) {
  const [users, departments, courses, sessions, semesters] = await Promise.all([
    User.find({ isDeleted: { $ne: true }, ...buildNameOrQuery(regex, [{ role: regex }]) })
      .select('firstName lastName loginIdentifier email role')
      .limit(limit)
      .lean(),
    Department.find({
      isDeleted: { $ne: true },
      $or: [{ name: regex }, { code: regex }, { faculty: regex }]
    })
      .select('name code faculty')
      .limit(limit)
      .lean(),
    Course.find({
      isDeleted: { $ne: true },
      $or: [{ code: regex }, { title: regex }, { programme: regex }]
    })
      .populate('departmentId', 'code name')
      .limit(limit)
      .lean(),
    AcademicSession.find({ name: regex }).limit(limit).lean(),
    Semester.find({ name: regex }).populate('sessionId', 'name').limit(limit).lean()
  ]);

  const groups = [];
  if (users.length) {
    groups.push({
      category: 'Users',
      icon: 'fa-users',
      items: users.map(u => ({
        title: `${u.firstName} ${u.lastName}`,
        subtitle: `${u.loginIdentifier}${u.email ? ' • ' + u.email : ''}`,
        badge: u.role,
        url: `/admin/users?q=${encodeURIComponent(u.loginIdentifier)}`
      }))
    });
  }
  if (departments.length) {
    groups.push({
      category: 'Departments',
      icon: 'fa-building',
      items: departments.map(d => ({
        title: `${d.name} (${d.code})`,
        subtitle: d.faculty ? `Faculty: ${d.faculty}` : 'Department',
        badge: d.code,
        url: `/admin/departments?q=${encodeURIComponent(d.code)}`
      }))
    });
  }
  if (courses.length) {
    groups.push({
      category: 'Courses',
      icon: 'fa-book',
      items: courses.map(c => ({
        title: `${c.code} - ${c.title}`,
        subtitle: `${c.departmentId ? c.departmentId.name : 'N/A'} • ${c.level} Level`,
        badge: `${c.creditUnits} CU`,
        url: `/admin/courses?q=${encodeURIComponent(c.code)}`
      }))
    });
  }
  const calendarItems = [
    ...sessions.map(s => ({
      title: s.name,
      subtitle: `Academic Session`,
      badge: s.status || 'Session',
      url: `/admin/calendar?q=${encodeURIComponent(s.name)}`
    })),
    ...semesters.map(sem => ({
      title: `${sem.name}${sem.sessionId ? ' (' + sem.sessionId.name + ')' : ''}`,
      subtitle: 'Semester',
      badge: sem.isActive ? 'Active' : 'Inactive',
      url: `/admin/calendar?q=${encodeURIComponent(sem.name)}`
    }))
  ];
  if (calendarItems.length) {
    groups.push({ category: 'Academic Calendar', icon: 'fa-calendar-alt', items: calendarItems });
  }
  return groups;
}

async function searchHod(user, regex, limit) {
  const hodProfile = await HodProfile.findOne({ userId: user._id, isDeleted: false }).lean();
  if (!hodProfile || !hodProfile.departmentId) return [];

  const deptId = hodProfile.departmentId;
  const [courses, requests, lecturerProfiles, studentProfiles] = await Promise.all([
    Course.find({
      departmentId: deptId,
      isDeleted: { $ne: true },
      $or: [{ code: regex }, { title: regex }, { programme: regex }]
    }).limit(limit).lean(),
    LecturerRequest.find({
      departmentId: deptId,
      $or: [{ firstName: regex }, { lastName: regex }, { email: regex }, { staffNumber: regex }, { status: regex }]
    }).limit(limit).lean(),
    LecturerProfile.find({ departmentId: deptId, isDeleted: false }).select('userId responsibilities').lean(),
    StudentProfile.find({ departmentId: deptId, isDeleted: false }).select('userId level').lean()
  ]);

  const deptCourseIds = (await Course.find({ departmentId: deptId }).select('_id').lean()).map(c => c._id);
  const offeringMatches = await CourseOffering.find({ courseId: { $in: deptCourseIds }, isDeleted: { $ne: true } })
    .populate('courseId sessionId semesterId')
    .lean();
  const offerings = offeringMatches.filter(o =>
    o.courseId && (
      regex.test(o.courseId.code || '') ||
      regex.test(o.courseId.title || '') ||
      regex.test((o.sessionId && o.sessionId.name) || '') ||
      regex.test((o.semesterId && o.semesterId.name) || '') ||
      regex.test(o.status || '')
    )
  ).slice(0, limit);

  const lectUserIds = lecturerProfiles.map(l => l.userId);
  const studUserIds = studentProfiles.map(s => s.userId);

  const [lecturers, students] = await Promise.all([
    lectUserIds.length
      ? User.find({ _id: { $in: lectUserIds }, isDeleted: { $ne: true }, ...buildNameOrQuery(regex) })
          .select('firstName lastName loginIdentifier email')
          .limit(limit)
          .lean()
      : [],
    studUserIds.length
      ? User.find({ _id: { $in: studUserIds }, isDeleted: { $ne: true }, ...buildNameOrQuery(regex) })
          .select('firstName lastName loginIdentifier email')
          .limit(limit)
          .lean()
      : []
  ]);

  const groups = [];
  if (courses.length) {
    groups.push({
      category: 'Courses',
      icon: 'fa-book',
      items: courses.map(c => ({
        title: `${c.code} - ${c.title}`,
        subtitle: `${c.programme} • ${c.level} Level`,
        badge: c.status,
        url: `/hod/courses?q=${encodeURIComponent(c.code)}`
      }))
    });
  }
  if (offerings.length) {
    groups.push({
      category: 'Course Offerings',
      icon: 'fa-chalkboard',
      items: offerings.map(o => ({
        title: `${o.courseId.code} - ${o.courseId.title}`,
        subtitle: `${o.sessionId ? o.sessionId.name : 'N/A'} • ${o.semesterId ? o.semesterId.name : 'N/A'}`,
        badge: o.status,
        url: `/hod/offerings?q=${encodeURIComponent(o.courseId.code)}`
      }))
    });
  }
  if (requests.length) {
    groups.push({
      category: 'Lecturer Requests',
      icon: 'fa-chalkboard-teacher',
      items: requests.map(r => ({
        title: `${r.firstName} ${r.lastName}`,
        subtitle: `${r.staffNumber} • ${r.email}`,
        badge: r.status,
        url: `/hod/lecturer-requests?q=${encodeURIComponent(r.staffNumber)}`
      }))
    });
  }
  if (lecturers.length) {
    groups.push({
      category: 'Department Lecturers',
      icon: 'fa-user-tie',
      items: lecturers.map(l => ({
        title: `${l.firstName} ${l.lastName}`,
        subtitle: l.loginIdentifier,
        badge: 'Lecturer',
        url: `/hod/coordinators?q=${encodeURIComponent(l.loginIdentifier)}`
      }))
    });
  }
  if (students.length) {
    groups.push({
      category: 'Students',
      icon: 'fa-user-graduate',
      items: students.map(s => {
        const sp = studentProfiles.find(p => p.userId.toString() === s._id.toString());
        return {
          title: `${s.firstName} ${s.lastName}`,
          subtitle: `${s.loginIdentifier}${sp ? ' • ' + sp.level + ' Level' : ''}`,
          badge: 'Student',
          url: `/hod/students?q=${encodeURIComponent(s.loginIdentifier)}`
        };
      })
    });
  }
  return groups;
}

async function searchLecturer(user, regex, limit) {
  const profile = await LecturerProfile.findOne({ userId: user._id, isDeleted: false }).lean();
  if (!profile) return [];

  const assignedOfferings = await CourseOffering.find({
    lecturerId: profile._id,
    isDeleted: { $ne: true }
  })
    .populate('courseId sessionId semesterId')
    .lean();

  const matchingOfferings = assignedOfferings.filter(o =>
    o.courseId && (
      regex.test(o.courseId.code || '') ||
      regex.test(o.courseId.title || '') ||
      regex.test((o.sessionId && o.sessionId.name) || '') ||
      regex.test((o.semesterId && o.semesterId.name) || '')
    )
  ).slice(0, limit);

  const offeringIds = assignedOfferings.map(o => o._id);
  const assessments = offeringIds.length
    ? await Assessment.find({ courseOfferingId: { $in: offeringIds }, title: regex })
        .populate({ path: 'courseOfferingId', populate: { path: 'courseId', select: 'code' } })
        .limit(limit)
        .lean()
    : [];

  const groups = [];
  if (matchingOfferings.length) {
    groups.push({
      category: 'My Courses',
      icon: 'fa-book-open',
      items: matchingOfferings.map(o => ({
        title: `${o.courseId.code} - ${o.courseId.title}`,
        subtitle: `${o.sessionId ? o.sessionId.name : 'N/A'} • ${o.semesterId ? o.semesterId.name : 'N/A'}`,
        badge: o.status,
        url: `/lecturer/assessments?courseOfferingId=${o._id}`
      }))
    });
  }
  if (assessments.length) {
    groups.push({
      category: 'Assessments',
      icon: 'fa-tasks',
      items: assessments.map(a => ({
        title: a.title,
        subtitle: `${a.courseOfferingId && a.courseOfferingId.courseId ? a.courseOfferingId.courseId.code : 'Course'} • Weight: ${a.weight}%`,
        badge: a.status,
        url: `/lecturer/assessments?courseOfferingId=${a.courseOfferingId._id}&q=${encodeURIComponent(a.title)}`
      }))
    });
  }

  // Only Level Coordinators may search students in their assigned levels
  if (
    Array.isArray(profile.responsibilities) &&
    profile.responsibilities.includes('LEVEL_COORDINATOR') &&
    profile.departmentId &&
    Array.isArray(profile.assignedLevels) &&
    profile.assignedLevels.length > 0
  ) {
    const spList = await StudentProfile.find({
      departmentId: profile.departmentId,
      level: { $in: profile.assignedLevels },
      isDeleted: false
    }).select('userId level').lean();

    const userIds = spList.map(s => s.userId);
    const students = userIds.length
      ? await User.find({ _id: { $in: userIds }, isDeleted: { $ne: true }, ...buildNameOrQuery(regex) })
          .select('firstName lastName loginIdentifier')
          .limit(limit)
          .lean()
      : [];

    if (students.length) {
      groups.push({
        category: 'My Level Students',
        icon: 'fa-user-graduate',
        items: students.map(s => {
          const sp = spList.find(p => p.userId.toString() === s._id.toString());
          return {
            title: `${s.firstName} ${s.lastName}`,
            subtitle: `${s.loginIdentifier}${sp ? ' • ' + sp.level + ' Level' : ''}`,
            badge: 'Student',
            url: `/lecturer/students?q=${encodeURIComponent(s.loginIdentifier)}`
          };
        })
      });
    }
  }

  return groups;
}

async function searchStudent(user, regex, limit) {
  const profile = await StudentProfile.findOne({ userId: user._id, isDeleted: false }).lean();
  if (!profile) return [];

  const [settings, enrollments] = await Promise.all([
    SystemSetting.findOne().lean(),
    Enrollment.find({ studentId: profile._id, status: 'Enrolled' })
      .populate({
        path: 'courseOfferingId',
        populate: [{ path: 'courseId', select: 'code title creditUnits' }, { path: 'semesterId', select: 'name' }]
      })
      .lean()
  ]);

  const enrolledMatches = enrollments.filter(e =>
    e.courseOfferingId && e.courseOfferingId.courseId && (
      regex.test(e.courseOfferingId.courseId.code || '') ||
      regex.test(e.courseOfferingId.courseId.title || '')
    )
  ).slice(0, limit);

  let availableMatches = [];
  if (settings && settings.currentAcademicSession && settings.currentSemester && profile.departmentId) {
    const enrolledIds = enrollments.map(e => e.courseOfferingId && e.courseOfferingId._id).filter(Boolean);
    const candidates = await CourseOffering.find({
      _id: { $nin: enrolledIds },
      sessionId: settings.currentAcademicSession,
      semesterId: settings.currentSemester,
      status: 'Published',
      isDeleted: { $ne: true }
    }).populate('courseId').lean();

    availableMatches = candidates.filter(o =>
      o.courseId &&
      o.courseId.isDeleted !== true &&
      o.courseId.status !== 'Archived' &&
      o.courseId.departmentId &&
      o.courseId.departmentId.toString() === profile.departmentId.toString() &&
      (regex.test(o.courseId.code || '') || regex.test(o.courseId.title || ''))
    ).slice(0, limit);
  }

  const enrollmentIds = enrollments.map(e => e._id);
  const results = enrollmentIds.length
    ? await Result.find({ enrollmentId: { $in: enrollmentIds }, status: 'Published' })
        .populate({
          path: 'enrollmentId',
          populate: { path: 'courseOfferingId', populate: [{ path: 'courseId', select: 'code title' }, { path: 'semesterId', select: 'name' }] }
        })
        .lean()
    : [];

  const resultMatches = results.filter(r => {
    const course = r.enrollmentId && r.enrollmentId.courseOfferingId && r.enrollmentId.courseOfferingId.courseId;
    if (!course) return false;
    return regex.test(course.code || '') || regex.test(course.title || '') || regex.test(r.letterGrade || '');
  }).slice(0, limit);

  const groups = [];
  const courseItems = [
    ...enrolledMatches.map(e => ({
      title: `${e.courseOfferingId.courseId.code} - ${e.courseOfferingId.courseId.title}`,
      subtitle: `${e.courseOfferingId.semesterId ? e.courseOfferingId.semesterId.name : 'Current'}`,
      badge: 'Enrolled',
      url: `/student/courses?q=${encodeURIComponent(e.courseOfferingId.courseId.code)}`
    })),
    ...availableMatches.map(o => ({
      title: `${o.courseId.code} - ${o.courseId.title}`,
      subtitle: 'Available to register',
      badge: 'Available',
      url: `/student/courses?q=${encodeURIComponent(o.courseId.code)}`
    }))
  ];
  if (courseItems.length) {
    groups.push({ category: 'Courses', icon: 'fa-book-reader', items: courseItems });
  }
  if (resultMatches.length) {
    groups.push({
      category: 'Published Results',
      icon: 'fa-award',
      items: resultMatches.map(r => {
        const c = r.enrollmentId.courseOfferingId.courseId;
        return {
          title: `${c.code} - ${c.title}`,
          subtitle: `Grade: ${r.letterGrade} (${r.gradePoint} pts)`,
          badge: r.letterGrade,
          url: `/student/results?q=${encodeURIComponent(c.code)}`
        };
      })
    });
  }
  return groups;
}

exports.globalSearch = async (req, res, next) => {
  try {
    const query = String(req.query.q || '').trim();
    const wantsJson = req.xhr || (req.headers.accept && req.headers.accept.indexOf('application/json') > -1) || req.query.format === 'json';
    const limit = wantsJson ? 5 : 25;

    let groups = [];
    if (query.length >= 1) {
      const regex = new RegExp(escapeRegex(query), 'i');
      switch (req.user.role) {
        case 'Admin':
          groups = await searchAdmin(regex, limit);
          break;
        case 'HOD':
          groups = await searchHod(req.user, regex, limit);
          break;
        case 'Lecturer':
          groups = await searchLecturer(req.user, regex, limit);
          break;
        case 'Student':
          groups = await searchStudent(req.user, regex, limit);
          break;
        default:
          groups = [];
      }
    }

    const totalResults = groups.reduce((sum, g) => sum + g.items.length, 0);

    if (wantsJson) {
      return ResponseHandler.success(res, { query, totalResults, groups });
    }

    res.render('search', {
      title: 'Search Results',
      path: '/search',
      query,
      totalResults,
      groups
    });
  } catch (err) {
    next(err);
  }
};
