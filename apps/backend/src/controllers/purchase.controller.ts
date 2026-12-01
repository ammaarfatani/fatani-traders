import { Request, Response, NextFunction } from 'express';
import { PurchaseService } from '../services/purchase.service';
import {
  PurchaseCreateSchema,
  PurchaseUpdateSchema,
  PostPurchaseExpenseSchema,
  LotExpenseUpdateSchema,
  WeightDeductionCreateSchema,
  WeightDeductionUpdateSchema,
  ConvertExpenseToDeductionSchema,
} from '@fatani/shared';
import { AppError } from '../middleware/errorHandler';

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

function assertValidId(id: string, label: string): string {
  if (!id || !OBJECT_ID_REGEX.test(id)) {
    throw new AppError(`Invalid ${label} ID format`, 400);
  }
  return id;
}

export class PurchaseController {
  static async create(req: Request, res: Response, next: NextFunction) {
    try {
      const validated = PurchaseCreateSchema.parse(req.body);
      const result = await PurchaseService.createPurchase({
        ...validated,
        userId: req.user?.id,
      });

      return res.status(201).json({
        success: true,
        message: 'Purchase recorded and lot created successfully',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async addExpense(req: Request, res: Response, next: NextFunction) {
    try {
      const rawLotId = Array.isArray(req.params.lotId) ? req.params.lotId[0] : req.params.lotId;
      const lotId = assertValidId(rawLotId, 'stock lot');
      const validated = PostPurchaseExpenseSchema.parse(req.body);
      const result = await PurchaseService.addPostPurchaseExpense({
        ...validated,
        lotId,
        userId: req.user?.id,
      });

      return res.status(200).json({
        success: true,
        message: result.deduplicated
          ? 'Expense already recorded for this request'
          : 'Expense added to lot and landed cost updated successfully',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async list(req: Request, res: Response, next: NextFunction) {
    try {
      const page = parseInt(req.query.page as string, 10) || 1;
      const limit = parseInt(req.query.limit as string, 10) || 20;
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const status = req.query.status as 'ALL' | 'PAID' | 'PARTIAL' | 'UNPAID' | undefined;
      const supplierId = typeof req.query.supplierId === 'string' ? req.query.supplierId : undefined;
      const unknownSupplier = req.query.unknownSupplier === 'true';

      const result = await PurchaseService.getPurchases(page, limit, search, status, supplierId, unknownSupplier);
      return res.status(200).json({
        success: true,
        data: result.purchases,
        summary: result.summary,
        pagination: result.pagination,
      });
    } catch (err) {
      next(err);
    }
  }

  static async getNextNumber(req: Request, res: Response, next: NextFunction) {
    try {
      const nextNumber = await PurchaseService.generatePurchaseNumber();
      return res.status(200).json({
        success: true,
        data: { nextNumber },
      });
    } catch (err) {
      next(err);
    }
  }

  static async getPayable(req: Request, res: Response, next: NextFunction) {
    try {
      const payablePurchases = await PurchaseService.getPayablePurchases();
      return res.status(200).json({
        success: true,
        data: payablePurchases,
      });
    } catch (err) {
      next(err);
    }
  }

  static async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const purchase = await PurchaseService.getPurchaseById(id);
      return res.status(200).json({
        success: true,
        data: purchase,
      });
    } catch (err) {
      next(err);
    }
  }

  static async update(req: Request, res: Response, next: NextFunction) {
    try {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const validated = PurchaseUpdateSchema.parse(req.body);
      const updated = await PurchaseService.updatePurchase(id, {
        ...validated,
        userId: req.user?.id,
      });
      return res.status(200).json({
        success: true,
        message: 'Purchase updated successfully',
        data: updated,
      });
    } catch (err) {
      next(err);
    }
  }

  static async delete(req: Request, res: Response, next: NextFunction) {
    try {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const result = await PurchaseService.deletePurchase(id, req.user?.id);
      return res.status(200).json({
        success: true,
        message: result.message,
      });
    } catch (err) {
      next(err);
    }
  }

  static async updateExpense(req: Request, res: Response, next: NextFunction) {
    try {
      const rawExpenseId = Array.isArray(req.params.expenseId) ? req.params.expenseId[0] : req.params.expenseId;
      const expenseId = assertValidId(rawExpenseId, 'lot expense');
      const validated = LotExpenseUpdateSchema.parse(req.body);
      const result = await PurchaseService.updateLotExpense(expenseId, {
        ...validated,
        userId: req.user?.id,
      });
      return res.status(200).json({
        success: true,
        message: 'Landed expense updated successfully',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async deleteExpense(req: Request, res: Response, next: NextFunction) {
    try {
      const rawExpenseId = Array.isArray(req.params.expenseId) ? req.params.expenseId[0] : req.params.expenseId;
      const expenseId = assertValidId(rawExpenseId, 'lot expense');
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
      const result = await PurchaseService.deleteLotExpense(expenseId, req.user?.id, reason);
      return res.status(200).json({
        success: true,
        message: result.message,
      });
    } catch (err) {
      next(err);
    }
  }

  static async addWeightDeduction(req: Request, res: Response, next: NextFunction) {
    try {
      const rawLotId = Array.isArray(req.params.lotId) ? req.params.lotId[0] : req.params.lotId;
      const lotId = assertValidId(rawLotId, 'stock lot');
      const validated = WeightDeductionCreateSchema.parse(req.body);
      const result = await PurchaseService.addWeightDeduction({
        ...validated,
        lotId,
        userId: req.user?.id,
      });

      return res.status(200).json({
        success: true,
        message: result.deduplicated
          ? 'Weight deduction already recorded for this request'
          : 'Weight deduction recorded and net sellable weight & landed cost updated',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async updateWeightDeduction(req: Request, res: Response, next: NextFunction) {
    try {
      const rawDeductionId = Array.isArray(req.params.deductionId)
        ? req.params.deductionId[0]
        : req.params.deductionId;
      const deductionId = assertValidId(rawDeductionId, 'weight deduction');
      const validated = WeightDeductionUpdateSchema.parse(req.body);
      const result = await PurchaseService.updateWeightDeduction(deductionId, {
        ...validated,
        userId: req.user?.id,
      });

      return res.status(200).json({
        success: true,
        message: 'Weight deduction updated and landed cost recalculated',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async deleteWeightDeduction(req: Request, res: Response, next: NextFunction) {
    try {
      const rawDeductionId = Array.isArray(req.params.deductionId)
        ? req.params.deductionId[0]
        : req.params.deductionId;
      const deductionId = assertValidId(rawDeductionId, 'weight deduction');
      const result = await PurchaseService.deleteWeightDeduction(deductionId, req.user?.id);

      return res.status(200).json({
        success: true,
        message: result.message,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async convertExpenseToDeduction(req: Request, res: Response, next: NextFunction) {
    try {
      const rawExpenseId = Array.isArray(req.params.expenseId) ? req.params.expenseId[0] : req.params.expenseId;
      const expenseId = assertValidId(rawExpenseId, 'lot expense');
      const validated = ConvertExpenseToDeductionSchema.parse(req.body);
      const result = await PurchaseService.convertExpenseToWeightDeduction(expenseId, {
        ...validated,
        userId: req.user?.id,
      });

      return res.status(200).json({
        success: true,
        message: 'Monetary packaging expense converted to weight deduction and landed cost recalculated',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }
}
