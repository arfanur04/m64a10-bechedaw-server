import type { Request, Response } from 'express';
import { asyncHandler } from '../../shared/asyncHandler.js';
import { sendResponse } from '../../shared/sendResponse.js';
import * as categoryService from './category.service.js';
import type { CreateCategoryInput, UpdateCategoryInput } from './category.validation.js';

export const listCategories = asyncHandler(async (req: Request, res: Response) => {
  const search = typeof req.query.search === 'string' ? req.query.search : undefined;
  const categories = await categoryService.listCategories(true, search);
  sendResponse(res, { message: 'Categories retrieved', data: categories });
});

export const getCategory = asyncHandler(async (req: Request, res: Response) => {
  const category = await categoryService.getCategoryById(req.params.id as string);
  sendResponse(res, { message: 'Category retrieved', data: category });
});

export const createCategory = asyncHandler(async (req: Request, res: Response) => {
  const input = (req.validated?.body ?? req.body) as CreateCategoryInput;
  const category = await categoryService.createCategory(input, req.file);
  sendResponse(res, { statusCode: 201, message: 'Category created', data: category });
});

export const updateCategory = asyncHandler(async (req: Request, res: Response) => {
  const input = (req.validated?.body ?? req.body) as UpdateCategoryInput;
  const category = await categoryService.updateCategory(req.params.id as string, input, req.file);
  sendResponse(res, { message: 'Category updated', data: category });
});

export const deleteCategory = asyncHandler(async (req: Request, res: Response) => {
  await categoryService.deleteCategory(req.params.id as string);
  sendResponse(res, { message: 'Category deleted', data: {} });
});
