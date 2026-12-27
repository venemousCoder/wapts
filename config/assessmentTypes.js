const DEFAULT_ASSESSMENT_TYPES = [
  { name: 'Quiz', defaultWeight: 10, description: 'Short quiz or pop test', isActive: true },
  { name: 'Assignment', defaultWeight: 10, description: 'Take-home or coursework assignment', isActive: true },
  { name: 'Continuous Assessment', defaultWeight: 20, description: 'Ongoing tests and coursework', isActive: true },
  { name: 'Midterm', defaultWeight: 20, description: 'Mid-semester examination', isActive: true },
  { name: 'Practical', defaultWeight: 15, description: 'Practical evaluation', isActive: true },
  { name: 'Laboratory', defaultWeight: 15, description: 'Laboratory work and report', isActive: true },
  { name: 'Presentation', defaultWeight: 10, description: 'Oral or group presentation', isActive: true },
  { name: 'Project', defaultWeight: 30, description: 'Course or capstone project', isActive: true },
  { name: 'Exam', defaultWeight: 60, description: 'Final examination', isActive: true }
];

module.exports = {
  DEFAULT_ASSESSMENT_TYPES
};
