-- DropIndex
DROP INDEX "document_operations_document_id_idx";

-- DropIndex
DROP INDEX "document_operations_document_id_version_idx";

-- CreateIndex
CREATE UNIQUE INDEX "document_operations_document_id_version_key" ON "document_operations"("document_id", "version");
