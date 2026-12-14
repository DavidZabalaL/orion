-- CreateTable
CREATE TABLE "ReporteGenerado" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "reporteProgramadoId" TEXT,
    "desde" TIMESTAMP(3) NOT NULL,
    "hasta" TIMESTAMP(3) NOT NULL,
    "datos" JSONB NOT NULL,
    "config" JSONB NOT NULL,
    "recalculado" BOOLEAN NOT NULL DEFAULT false,
    "creadoPorId" TEXT,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReporteGenerado_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReporteGenerado_token_key" ON "ReporteGenerado"("token");

-- CreateIndex
CREATE INDEX "ReporteGenerado_reporteProgramadoId_hasta_idx" ON "ReporteGenerado"("reporteProgramadoId", "hasta");

-- AddForeignKey
ALTER TABLE "ReporteGenerado" ADD CONSTRAINT "ReporteGenerado_reporteProgramadoId_fkey" FOREIGN KEY ("reporteProgramadoId") REFERENCES "ReporteProgramado"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReporteGenerado" ADD CONSTRAINT "ReporteGenerado_creadoPorId_fkey" FOREIGN KEY ("creadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

