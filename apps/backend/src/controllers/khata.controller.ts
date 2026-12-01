import { Request, Response, NextFunction } from 'express';
import { KhataService } from '../services/khata.service';
import {
  KhataAccountCreateSchema,
  KhataAccountUpdateSchema,
  KhataTransactionCreateSchema,
  KhataTransactionUpdateSchema,
  KhataBulkTransactionsSchema,
  KhataTransferBalanceSchema,
} from '@fatani/shared';

function paramStr(val: string | string[]): string {
  return Array.isArray(val) ? val[0] : val;
}

export class KhataController {
  static async list(req: Request, res: Response, next: NextFunction) {
    try {
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const accountType = typeof req.query.accountType === 'string' ? req.query.accountType : undefined;
      const includeArchived = req.query.includeArchived === 'true';
      const onlyArchived = req.query.onlyArchived === 'true';

      const result = await KhataService.listKhatas({
        search,
        accountType,
        includeArchived,
        onlyArchived,
      });

      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const id = paramStr(req.params.id);
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const type = typeof req.query.type === 'string' ? req.query.type : undefined;
      const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : undefined;
      const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : undefined;

      const khata = await KhataService.getKhataById(id, { search, type, startDate, endDate });
      return res.status(200).json({
        success: true,
        data: khata,
      });
    } catch (err) {
      next(err);
    }
  }

  static async create(req: Request, res: Response, next: NextFunction) {
    try {
      const validated = KhataAccountCreateSchema.parse(req.body);
      const created = await KhataService.createKhata(validated, req.user?.id);
      return res.status(201).json({
        success: true,
        message: 'Khata register account created successfully',
        data: created,
      });
    } catch (err) {
      next(err);
    }
  }

  static async update(req: Request, res: Response, next: NextFunction) {
    try {
      const id = paramStr(req.params.id);
      const validated = KhataAccountUpdateSchema.parse(req.body);
      const updated = await KhataService.updateKhata(id, validated, req.user?.id);
      return res.status(200).json({
        success: true,
        message: 'Khata register account updated successfully',
        data: updated,
      });
    } catch (err) {
      next(err);
    }
  }

  static async archive(req: Request, res: Response, next: NextFunction) {
    try {
      const id = paramStr(req.params.id);
      const isArchived = req.body?.isArchived !== false;
      const updated = await KhataService.archiveKhata(id, isArchived, req.user?.id);
      return res.status(200).json({
        success: true,
        message: isArchived ? 'Khata account archived' : 'Khata account restored',
        data: updated,
      });
    } catch (err) {
      next(err);
    }
  }

  static async delete(req: Request, res: Response, next: NextFunction) {
    try {
      const id = paramStr(req.params.id);
      const result = await KhataService.deleteKhata(id, req.user?.id);
      return res.status(200).json({
        success: true,
        message: result.message,
      });
    } catch (err) {
      next(err);
    }
  }

  static async addTransaction(req: Request, res: Response, next: NextFunction) {
    try {
      const khataId = paramStr(req.params.id);
      const validated = KhataTransactionCreateSchema.parse(req.body);
      const result = await KhataService.addTransaction(khataId, validated, req.user?.id);
      return res.status(result.deduplicated ? 200 : 201).json({
        success: true,
        message: result.deduplicated
          ? 'Transaction already recorded for this request'
          : 'Historical transaction recorded and running balances updated',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async bulkAddTransactions(req: Request, res: Response, next: NextFunction) {
    try {
      const khataId = paramStr(req.params.id);
      const validated = KhataBulkTransactionsSchema.parse(req.body);
      const result = await KhataService.bulkAddTransactions(khataId, validated, req.user?.id);
      return res.status(result.deduplicated ? 200 : 201).json({
        success: true,
        message: result.deduplicated
          ? 'Bulk batch already imported'
          : `${result.insertedCount} historical transaction(s) recorded successfully`,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async updateTransaction(req: Request, res: Response, next: NextFunction) {
    try {
      const txId = paramStr(req.params.txId);
      const validated = KhataTransactionUpdateSchema.parse(req.body);
      const result = await KhataService.updateTransaction(txId, validated, req.user?.id);
      return res.status(200).json({
        success: true,
        message: 'Historical transaction updated and running balances recalculated',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async deleteTransaction(req: Request, res: Response, next: NextFunction) {
    try {
      const txId = paramStr(req.params.txId);
      const result = await KhataService.deleteTransaction(txId, req.user?.id);
      return res.status(200).json({
        success: true,
        message: result.message,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async transferBalance(req: Request, res: Response, next: NextFunction) {
    try {
      const khataId = paramStr(req.params.id);
      const validated = KhataTransferBalanceSchema.parse(req.body);
      const result = await KhataService.transferBalanceToOperational(khataId, validated, req.user?.id);
      return res.status(200).json({
        success: true,
        message: result.deduplicated
          ? 'Balance transfer already processed'
          : 'Historical balance transferred to operational ledger cleanly',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }
}
