/**
 * Official National Universities Commission (NUC) 5.0-point
 * grading scale and degree classification bands for Nigeria.
 */

const DEFAULT_GRADE_SCALE = {
  name: 'NUC 5.0 Grading Scale',
  institution: 'National Universities Commission (NUC)',
  country: 'Nigeria',
  scaleMax: 5.0,
  isActive: true,
  grades: [
    { letterGrade: 'A', minScore: 70, maxScore: 100,   gradePoint: 5, description: 'Excellent' },
    { letterGrade: 'B', minScore: 60, maxScore: 69.99, gradePoint: 4, description: 'Very Good' },
    { letterGrade: 'C', minScore: 50, maxScore: 59.99, gradePoint: 3, description: 'Good' },
    { letterGrade: 'D', minScore: 45, maxScore: 49.99, gradePoint: 2, description: 'Fair' },
    { letterGrade: 'E', minScore: 40, maxScore: 44.99, gradePoint: 1, description: 'Pass' },
    { letterGrade: 'F', minScore: 0,  maxScore: 39.99, gradePoint: 0, description: 'Fail' }
  ]
};

const DEFAULT_DEGREE_CLASS = {
  name: 'NUC 5.0 Degree Classification',
  institution: 'National Universities Commission (NUC)',
  country: 'Nigeria',
  scaleMax: 5.0,
  isActive: true,
  classes: [
    { className: 'First Class Honours',                 minCGPA: 4.50, maxCGPA: 5.00, description: 'Highest academic distinction' },
    { className: 'Second Class Honours (Upper Division)', minCGPA: 3.50, maxCGPA: 4.49, description: 'Upper division honours' },
    { className: 'Second Class Honours (Lower Division)', minCGPA: 2.40, maxCGPA: 3.49, description: 'Lower division honours' },
    { className: 'Third Class Honours',                   minCGPA: 1.50, maxCGPA: 2.39, description: 'Third class honours' },
    { className: 'Pass',                                  minCGPA: 1.00, maxCGPA: 1.49, description: 'Pass degree' },
    { className: 'Fail',                                  minCGPA: 0.00, maxCGPA: 0.99, description: 'Below minimum graduation requirement' }
  ]
};

module.exports = {
  DEFAULT_GRADE_SCALE,
  DEFAULT_DEGREE_CLASS
};
