ALTER TABLE "CAIXAOPERACAO"
  ADD COLUMN IF NOT EXISTS observacoes text CHECK (length(observacoes) BETWEEN 1 AND 2000);

-- Manter nulo nos registros legados preserva o horário disponível na operação original.
ALTER TABLE "CAIXAMOVIMENTACAO" ADD COLUMN IF NOT EXISTS efetivado_em timestamptz;
ALTER TABLE "CAIXAMOVIMENTACAO" ALTER COLUMN efetivado_em SET DEFAULT clock_timestamp();
ALTER TABLE "CAIXARESERVA" ADD COLUMN IF NOT EXISTS reservado_em timestamptz;
ALTER TABLE "CAIXARESERVA" ALTER COLUMN reservado_em SET DEFAULT clock_timestamp();
ALTER TABLE "CAIXARESERVAEVENTO" ADD COLUMN IF NOT EXISTS efetivado_em timestamptz;
ALTER TABLE "CAIXARESERVAEVENTO" ALTER COLUMN efetivado_em SET DEFAULT clock_timestamp();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgrelid = '"CAIXA"'::regclass AND tgname = 'caixa_identidade_imutavel'
  ) THEN
    CREATE TRIGGER caixa_identidade_imutavel BEFORE UPDATE OR DELETE OR TRUNCATE ON "CAIXA"
      FOR EACH STATEMENT EXECUTE FUNCTION impedir_alteracao_razao_caixa();
  END IF;
END
$$;
