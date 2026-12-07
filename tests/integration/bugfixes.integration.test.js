require('../setup');

const app = require('../../app');
const Department = require('../../models/Department');
const User = require('../../models/User');
const AcademicSession = require('../../models/AcademicSession');
const Semester = require('../../models/Semester');
const SystemSetting = require('../../models/SystemSetting');
const mailer = require('../../utils/mailer');
const {
  createTestUser,
  createTestDepartment,
  createStudentWithProfile,
  createLecturerWithProfile,
  authenticatedAgent
} = require('../helpers/testHelpers');

describe('Bugfix Regression Integration Tests', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('Admin HOD creation sends email, saves email on user, and validation error without Referer does not 404', async () => {
    const sendMailSpy = jest.spyOn(mailer, 'sendMail').mockResolvedValue({ mocked: true });
    const adminUser = await createTestUser('Admin', {
      loginIdentifier: 'admin_bugfix',
      loginType: 'ADMIN_USERNAME'
    });
    const dept = await createTestDepartment({ name: 'Physics', code: 'PHY' });
    const agent = await authenticatedAgent(app, adminUser);

    // 1. Validation failure without Referer should redirect to /admin/users?error=... instead of /admin (404)
    const badRes = await agent.post('/admin/users')
      .send({
        loginIdentifier: 'hod_phy@university.edu.ng',
        loginType: 'INSTITUTIONAL_EMAIL',
        password: 'password123',
        role: 'HOD',
        firstName: 'Ada'
        // missing lastName
      });
    expect(badRes.status).toBe(302);
    expect(badRes.headers.location).toMatch(/^\/admin\/users\?error=/);
    expect(badRes.headers.location).not.toContain('undefined');

    // 2. GET /admin should redirect cleanly rather than 404
    const rootAdminRes = await agent.get('/admin');
    expect(rootAdminRes.status).toBe(302);
    expect(rootAdminRes.headers.location).toBe('/admin/dashboard');

    // 3. Valid HOD creation saves email and triggers mailer
    const okRes = await agent.post('/admin/users')
      .send({
        loginIdentifier: 'hod_phy@university.edu.ng',
        loginType: 'INSTITUTIONAL_EMAIL',
        password: 'password123',
        role: 'HOD',
        firstName: 'Ada',
        lastName: 'Lovelace',
        departmentId: dept._id.toString(),
        appointmentDate: '2026-01-10'
      });
    expect(okRes.status).toBe(302);
    expect(okRes.headers.location).toBe('/admin/users?success=true');

    const createdHod = await User.findOne({ loginIdentifier: 'hod_phy@university.edu.ng' });
    expect(createdHod).toBeTruthy();
    expect(createdHod.email).toBe('hod_phy@university.edu.ng');
    expect(sendMailSpy).toHaveBeenCalledWith(
      'hod_phy@university.edu.ng',
      'WAPTS HOD Account Created',
      expect.stringContaining('hod_phy@university.edu.ng')
    );
  });

  test('Level Coordinator can create student (triggering email) and open Manage Registration without 500 error', async () => {
    const sendMailSpy = jest.spyOn(mailer, 'sendMail').mockResolvedValue({ mocked: true });
    const dept = await createTestDepartment({ name: 'Mathematics', code: 'MTH' });

    const session = await AcademicSession.create({
      name: '2025/2026',
      startDate: new Date('2025-09-01'),
      endDate: new Date('2026-07-01'),
      status: 'Active'
    });
    const semester = await Semester.create({
      sessionId: session._id,
      name: 'First',
      startDate: new Date('2025-09-01'),
      endDate: new Date('2026-01-31'),
      isCurrent: true
    });
    const coordinator = await createLecturerWithProfile(dept._id, {
      user: { loginIdentifier: 'coord@university.edu.ng' },
      profile: {
        responsibilities: ['LEVEL_COORDINATOR'],
        assignedLevels: [100]
      }
    });
    const student = await createStudentWithProfile(dept._id, {
      user: { loginIdentifier: 'MTH/2025/001' },
      profile: { level: 100 }
    });

    const agent = await authenticatedAgent(app, coordinator.user);

    // 1. Missing session/semester settings gives a clean error instead of TypeError reading 'toString'
    const missingSettingsRes = await agent.post('/lecturer/students/cohort-registration')
      .send({ level: '100' });
    expect(missingSettingsRes.status).toBe(302);
    expect(missingSettingsRes.headers.location).not.toContain('toString');

    await SystemSetting.create({
      currentAcademicSession: session._id,
      currentSemester: semester._id,
      maxCreditLoad: 24,
      minCreditLoad: 12
    });

    // 2. Toggle student status works cleanly
    const toggleRes = await agent.post(`/lecturer/students/${student.user._id}/toggle-status`);
    expect(toggleRes.status).toBe(302);
    expect(toggleRes.headers.location).toBe('/lecturer/students?success=true');
    // Toggle back to active
    await agent.post(`/lecturer/students/${student.user._id}/toggle-status`);

    // 3. Edit registration number works cleanly
    const editRegRes = await agent.post(`/lecturer/students/${student.user._id}/edit-reg-number`)
      .send({ newRegNumber: 'MTH/2025/001A' });
    expect(editRegRes.status).toBe(302);
    expect(editRegRes.headers.location).toBe('/lecturer/students?success=Registration+number+updated');

    // 4. Manage Registration should return 200 HTML (was 500 ReferenceError: enrollments is not defined)
    const regRes = await agent.get(`/lecturer/students/${student.user._id}/registration`);
    expect(regRes.status).toBe(200);
    expect(regRes.text).toContain('Course Registration');
    expect(regRes.text).toContain('Current Registration');

    // 5. Cohort Registration works cleanly
    const cohortRes = await agent.post('/lecturer/students/cohort-registration')
      .send({ level: '100' });
    expect(cohortRes.status).toBe(302);
    expect(cohortRes.headers.location).toMatch(/^\/lecturer\/students\?success=/);

    // 6. Creating a student sends email and redirects immediately
    const createRes = await agent.post('/lecturer/students')
      .send({
        loginIdentifier: 'MTH/2025/002',
        email: 'newstudent@example.com',
        firstName: 'Grace',
        lastName: 'Hopper',
        level: '100',
        admissionYear: '2025/2026',
        programme: 'BSc Mathematics'
      });
    expect(createRes.status).toBe(302);
    expect(createRes.headers.location).toBe('/lecturer/students?success=true');
    expect(sendMailSpy).toHaveBeenCalledWith(
      'newstudent@example.com',
      'WAPTS Student Account Created',
      expect.stringContaining('MTH/2025/002')
    );
  });
});
