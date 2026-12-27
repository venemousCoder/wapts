const GradeScale = require('../models/GradeScale');
const SystemSetting = require('../models/SystemSetting');
const { DEFAULT_GRADE_SCALE } = require('../config/gradeScale');

class GradeService {
  async getActiveGradeScale() {
    const settings = await SystemSetting.findOne().lean();

    if (settings && settings.activeGradeScale) {
      const configured = await GradeScale.findOne({ _id: settings.activeGradeScale, isActive: true }).lean();
      if (configured && Array.isArray(configured.grades) && configured.grades.length > 0) {
        return configured;
      }
    }

    const activeScheme = await GradeScale.findOne({
      isActive: true,
      grades: { $exists: true, $not: { $size: 0 } }
    }).sort({ updatedAt: -1 }).lean();

    return activeScheme || DEFAULT_GRADE_SCALE;
  }

  async getActiveGradeScales() {
    const activeScheme = await this.getActiveGradeScale();
    if (activeScheme && Array.isArray(activeScheme.grades) && activeScheme.grades.length > 0) {
      return [...activeScheme.grades]
        .sort((a, b) => b.minScore - a.minScore)
        .map((band) => ({
          ...band,
          minimumScore: band.minScore,
          maximumScore: band.maxScore
        }));
    }

    // Legacy fallback: flat GradeScale documents
    const legacyScales = await GradeScale.find({ isActive: true, minimumScore: { $exists: true } })
      .sort({ minimumScore: -1 })
      .lean();
    if (legacyScales.length > 0) return legacyScales;

    return DEFAULT_GRADE_SCALE.grades.map((band) => ({
      ...band,
      minimumScore: band.minScore,
      maximumScore: band.maxScore
    }));
  }

  async convertScoreToGrade(score) {
    const bands = await this.getActiveGradeScales();

    if (bands && bands.length > 0) {
      for (const band of bands) {
        const min = band.minScore ?? band.minimumScore;
        const max = band.maxScore ?? band.maximumScore;
        if (score >= min && score <= max) {
          return {
            letterGrade: band.letterGrade,
            gradePoint: band.gradePoint,
            isPass: band.gradePoint > 0
          };
        }
      }
    }

    // Fallback to canonical NUC 5.0 scale
    for (const band of DEFAULT_GRADE_SCALE.grades) {
      if (score >= band.minScore && score <= band.maxScore) {
        return {
          letterGrade: band.letterGrade,
          gradePoint: band.gradePoint,
          isPass: band.gradePoint > 0
        };
      }
    }

    return {
      letterGrade: 'F',
      gradePoint: 0,
      isPass: false
    };
  }

  async calculateSemesterGPA(results) {
    let totalGradePoints = 0;
    let totalCreditUnits = 0;

    for (const result of results) {
      // result.enrollmentId.courseOfferingId.courseId.creditUnits must be populated
      const creditUnits = result.enrollmentId?.courseOfferingId?.courseId?.creditUnits || 0;
      totalGradePoints += (result.gradePoint * creditUnits);
      totalCreditUnits += creditUnits;
    }

    if (totalCreditUnits === 0) return 0;

    return parseFloat((totalGradePoints / totalCreditUnits).toFixed(2));
  }
}

module.exports = new GradeService();
