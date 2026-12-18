CREATE TABLE "CAIXA" (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tipo text NOT NULL CHECK (tipo IN ('GERAL', 'SECAO')),
  secao_id integer UNIQUE REFERENCES "SESSAO" ("ID_SESSAO") ON DELETE RESTRICT,
  criado_em timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((tipo = 'GERAL') = (secao_id IS NULL))
);
CREATE UNIQUE INDEX caixa_geral_unico ON "CAIXA" (tipo) WHERE tipo = 'GERAL';

CREATE TABLE "CAIXAOPERACAO" (
  id uuid PRIMARY KEY,
  usuario_id integer NOT NULL REFERENCES "USUARIO" ("ID_USUARIO") ON DELETE RESTRICT,
  chave uuid NOT NULL,
  tipo text NOT NULL CHECK (length(tipo) BETWEEN 1 AND 60),
  dados jsonb NOT NULL,
  competencia date NOT NULL,
  descricao text NOT NULL CHECK (length(descricao) BETWEEN 1 AND 1000),
  documento text CHECK (length(documento) BETWEEN 1 AND 240),
  atividade_id integer REFERENCES "ATIVIDADE" ("ID_ATIVIDADE") ON DELETE RESTRICT,
  evento_id integer REFERENCES "EVENTO" ("ID_EVENTO") ON DELETE RESTRICT,
  prestacao_id integer REFERENCES "PRESTACAOCONTAS" ("ID_PRESTACAOCONTAS") ON DELETE RESTRICT,
  estorno_de uuid UNIQUE REFERENCES "CAIXAOPERACAO" (id) ON DELETE RESTRICT,
  criado_em timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (usuario_id, tipo, chave),
  UNIQUE (id, competencia),
  CHECK (id IS DISTINCT FROM estorno_de)
);
CREATE INDEX caixa_operacao_atividade ON "CAIXAOPERACAO" (atividade_id) WHERE atividade_id IS NOT NULL;
CREATE INDEX caixa_operacao_evento ON "CAIXAOPERACAO" (evento_id) WHERE evento_id IS NOT NULL;
CREATE INDEX caixa_operacao_prestacao ON "CAIXAOPERACAO" (prestacao_id) WHERE prestacao_id IS NOT NULL;

CREATE TABLE "CAIXAMOVIMENTACAO" (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  caixa_id integer NOT NULL REFERENCES "CAIXA" (id) ON DELETE RESTRICT,
  operacao_id uuid NOT NULL,
  competencia date NOT NULL,
  natureza text NOT NULL CHECK (natureza IN ('ENTRADA', 'SAIDA')),
  fato text NOT NULL CHECK (fato IN (
    'SALDO_INICIAL', 'AJUSTE', 'DOACAO', 'RESULTADO_EVENTO', 'RESULTADO_ATIVIDADE',
    'COBERTURA_DEFICIT', 'TRANSFERENCIA_ENVIADA', 'TRANSFERENCIA_RECEBIDA',
    'UTILIZACAO', 'DEVOLUCAO', 'ESTORNO'
  )),
  valor numeric(14, 2) NOT NULL CHECK (valor > 0),
  saldo_anterior numeric(14, 2) NOT NULL CHECK (saldo_anterior >= 0),
  saldo_posterior numeric(14, 2) NOT NULL CHECK (saldo_posterior >= 0),
  estorno_de bigint UNIQUE REFERENCES "CAIXAMOVIMENTACAO" (id) ON DELETE RESTRICT,
  FOREIGN KEY (operacao_id, competencia) REFERENCES "CAIXAOPERACAO" (id, competencia) ON DELETE RESTRICT,
  CHECK (saldo_posterior = saldo_anterior + CASE natureza WHEN 'ENTRADA' THEN valor ELSE -valor END),
  CHECK ((fato = 'ESTORNO') = (estorno_de IS NOT NULL)),
  CHECK (fato <> 'SALDO_INICIAL' OR natureza = 'ENTRADA')
);
CREATE INDEX caixa_movimento_extrato ON "CAIXAMOVIMENTACAO" (caixa_id, competencia, id);
CREATE INDEX caixa_movimento_operacao ON "CAIXAMOVIMENTACAO" (operacao_id);
CREATE UNIQUE INDEX caixa_saldo_inicial_unico ON "CAIXAMOVIMENTACAO" (caixa_id) WHERE fato = 'SALDO_INICIAL';

CREATE TABLE "CAIXARESERVA" (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  caixa_id integer NOT NULL REFERENCES "CAIXA" (id) ON DELETE RESTRICT,
  operacao_id uuid NOT NULL REFERENCES "CAIXAOPERACAO" (id) ON DELETE RESTRICT,
  valor numeric(14, 2) NOT NULL CHECK (valor > 0)
);
CREATE INDEX caixa_reserva_caixa ON "CAIXARESERVA" (caixa_id);
CREATE INDEX caixa_reserva_operacao ON "CAIXARESERVA" (operacao_id);

CREATE TABLE "CAIXARESERVAEVENTO" (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reserva_id bigint NOT NULL REFERENCES "CAIXARESERVA" (id) ON DELETE RESTRICT,
  operacao_id uuid NOT NULL REFERENCES "CAIXAOPERACAO" (id) ON DELETE RESTRICT,
  movimento_id bigint UNIQUE REFERENCES "CAIXAMOVIMENTACAO" (id) ON DELETE RESTRICT,
  tipo text NOT NULL CHECK (tipo IN ('LIBERACAO', 'BAIXA')),
  valor numeric(14, 2) NOT NULL CHECK (valor > 0),
  UNIQUE (reserva_id, operacao_id, tipo),
  CHECK ((tipo = 'BAIXA') = (movimento_id IS NOT NULL))
);

CREATE FUNCTION impedir_alteracao_razao_caixa() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'O histórico financeiro dos caixas é imutável' USING ERRCODE = '55000';
END
$$;
CREATE TRIGGER caixa_operacao_imutavel BEFORE UPDATE OR DELETE OR TRUNCATE ON "CAIXAOPERACAO"
  FOR EACH STATEMENT EXECUTE FUNCTION impedir_alteracao_razao_caixa();
CREATE TRIGGER caixa_movimento_imutavel BEFORE UPDATE OR DELETE OR TRUNCATE ON "CAIXAMOVIMENTACAO"
  FOR EACH STATEMENT EXECUTE FUNCTION impedir_alteracao_razao_caixa();
CREATE TRIGGER caixa_reserva_imutavel BEFORE UPDATE OR DELETE OR TRUNCATE ON "CAIXARESERVA"
  FOR EACH STATEMENT EXECUTE FUNCTION impedir_alteracao_razao_caixa();
CREATE TRIGGER caixa_reserva_evento_imutavel BEFORE UPDATE OR DELETE OR TRUNCATE ON "CAIXARESERVAEVENTO"
  FOR EACH STATEMENT EXECUTE FUNCTION impedir_alteracao_razao_caixa();

CREATE FUNCTION provisionar_caixa_secao() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "CAIXA" (tipo, secao_id) VALUES ('SECAO', NEW."ID_SESSAO")
  ON CONFLICT (secao_id) DO NOTHING;
  RETURN NEW;
END
$$;
CREATE TRIGGER secao_provisiona_caixa AFTER INSERT ON "SESSAO"
  FOR EACH ROW EXECUTE FUNCTION provisionar_caixa_secao();
INSERT INTO "CAIXA" (tipo) VALUES ('GERAL');
INSERT INTO "CAIXA" (tipo, secao_id) SELECT 'SECAO', "ID_SESSAO" FROM "SESSAO";
