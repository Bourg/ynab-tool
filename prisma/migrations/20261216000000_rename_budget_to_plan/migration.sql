-- YNAB renamed "budgets" to "plans". Rename in place so existing data is kept.

-- Plan (was Budget)
ALTER TABLE "Budget" RENAME TO "Plan";
ALTER TABLE "Plan" RENAME CONSTRAINT "Budget_pkey" TO "Plan_pkey";

-- UserPlanAssociation (was UserBudgetAssociation)
ALTER TABLE "UserBudgetAssociation" RENAME TO "UserPlanAssociation";
ALTER TABLE "UserPlanAssociation" RENAME COLUMN "budgetId" TO "planId";
ALTER INDEX "UserBudgetAssociation_userId_budgetId_key" RENAME TO "UserPlanAssociation_userId_planId_key";
ALTER TABLE "UserPlanAssociation" RENAME CONSTRAINT "UserBudgetAssociation_userId_fkey" TO "UserPlanAssociation_userId_fkey";
ALTER TABLE "UserPlanAssociation" RENAME CONSTRAINT "UserBudgetAssociation_budgetId_fkey" TO "UserPlanAssociation_planId_fkey";

-- Account
ALTER TABLE "Account" RENAME COLUMN "budgetId" TO "planId";
ALTER INDEX "Account_budgetId_sequence_idx" RENAME TO "Account_planId_sequence_idx";
ALTER TABLE "Account" RENAME CONSTRAINT "Account_budgetId_fkey" TO "Account_planId_fkey";

-- Category
ALTER TABLE "Category" RENAME COLUMN "budgetId" TO "planId";
ALTER INDEX "Category_budgetId_sequence_idx" RENAME TO "Category_planId_sequence_idx";
ALTER TABLE "Category" RENAME CONSTRAINT "Category_budgetId_fkey" TO "Category_planId_fkey";
