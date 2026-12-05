-- Captura de emisión (Fase 2): el usuario que captura es un id de Better Auth
-- (32 caracteres), que no entraba en varchar(20). Se amplía el campo.

ALTER TABLE "facturas" ALTER COLUMN "emitido_por" TYPE varchar(64);
