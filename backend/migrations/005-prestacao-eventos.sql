ALTER TABLE "EVENTO" ADD COLUMN IF NOT EXISTS "EVE_GERA_CREDITOS" boolean NOT NULL DEFAULT true;
ALTER TABLE "EVENTO" ADD COLUMN IF NOT EXISTS "EVE_ARRECADACAO_COLETIVA" boolean NOT NULL DEFAULT false;

CREATE TABLE "PRESTACAOEVENTO" (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  evento_id integer NOT NULL REFERENCES "EVENTO" ("ID_EVENTO") ON DELETE RESTRICT,
  autor_id integer NOT NULL REFERENCES "USUARIO" ("ID_USUARIO") ON DELETE RESTRICT,
  chave uuid NOT NULL,
  situacao text NOT NULL DEFAULT 'RASCUNHO' CHECK (situacao IN ('RASCUNHO', 'ABERTA', 'APROVADA', 'REJEITADA', 'CANCELADA', 'ESTORNADA')),
  versao integer NOT NULL DEFAULT 1 CHECK (versao > 0),
  configuracao jsonb NOT NULL DEFAULT '{}',
  apuracao jsonb,
  efetivacao_id uuid UNIQUE REFERENCES "CAIXAOPERACAO" (id) ON DELETE RESTRICT,
  criado_em timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (autor_id, chave)
);
CREATE UNIQUE INDEX prestacao_evento_vigente ON "PRESTACAOEVENTO" (evento_id) WHERE situacao NOT IN ('CANCELADA', 'ESTORNADA');

CREATE TABLE "PRESTACAOEVENTOOPERACAO" (
  prestacao_id integer NOT NULL REFERENCES "PRESTACAOEVENTO" (id) ON DELETE RESTRICT,
  chave varchar(64) NOT NULL,
  descricao varchar(180) NOT NULL,
  dados jsonb NOT NULL,
  PRIMARY KEY (prestacao_id, chave)
);

CREATE TABLE "PRESTACAOEVENTOCAIXA" (
  prestacao_id integer NOT NULL,
  operacao varchar(64) NOT NULL,
  caixa_id integer NOT NULL REFERENCES "CAIXA" (id) ON DELETE RESTRICT,
  participantes integer NOT NULL CHECK (participantes >= 0),
  convidados integer NOT NULL CHECK (convidados >= 0),
  PRIMARY KEY (prestacao_id, operacao, caixa_id),
  FOREIGN KEY (prestacao_id, operacao) REFERENCES "PRESTACAOEVENTOOPERACAO" ON DELETE RESTRICT
);
CREATE INDEX prestacao_evento_caixa ON "PRESTACAOEVENTOCAIXA" (caixa_id, prestacao_id);

CREATE TABLE "PRESTACAOEVENTOLINHA" (
  prestacao_id integer NOT NULL REFERENCES "PRESTACAOEVENTO" (id) ON DELETE RESTRICT,
  chave varchar(64) NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('RECEITA', 'DESPESA')),
  operacao varchar(64),
  valor numeric(14, 2) NOT NULL CHECK (valor > 0),
  categoria_id integer REFERENCES "PRESTACAOCONTASCATEGORIA" ("ID_PCC") ON DELETE RESTRICT,
  dados jsonb NOT NULL,
  PRIMARY KEY (prestacao_id, chave),
  FOREIGN KEY (prestacao_id, operacao) REFERENCES "PRESTACAOEVENTOOPERACAO" ON DELETE RESTRICT,
  CHECK (tipo <> 'RECEITA' OR (operacao IS NOT NULL AND categoria_id IS NULL))
);

CREATE TABLE "PRESTACAOEVENTOCREDITO" (
  prestacao_id integer NOT NULL,
  receita varchar(64) NOT NULL,
  credito_id integer PRIMARY KEY REFERENCES "LANCREDITO" ("ID_LANCREDITO") ON DELETE RESTRICT,
  valor numeric(14, 2) NOT NULL CHECK (valor > 0),
  FOREIGN KEY (prestacao_id, receita) REFERENCES "PRESTACAOEVENTOLINHA" ON DELETE RESTRICT
);
CREATE INDEX prestacao_evento_credito_linha ON "PRESTACAOEVENTOCREDITO" (prestacao_id, receita);

CREATE TABLE "PRESTACAOEVENTOACAO" (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  prestacao_id integer NOT NULL REFERENCES "PRESTACAOEVENTO" (id) ON DELETE RESTRICT,
  usuario_id integer NOT NULL REFERENCES "USUARIO" ("ID_USUARIO") ON DELETE RESTRICT,
  chave uuid NOT NULL,
  acao text NOT NULL,
  anterior text,
  situacao text NOT NULL,
  operacao_id uuid REFERENCES "CAIXAOPERACAO" (id) ON DELETE RESTRICT,
  entrada jsonb NOT NULL,
  dados jsonb NOT NULL DEFAULT '{}',
  criado_em timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (prestacao_id, usuario_id, chave)
);
CREATE TRIGGER prestacao_evento_acao_imutavel BEFORE UPDATE OR DELETE OR TRUNCATE ON "PRESTACAOEVENTOACAO"
  FOR EACH STATEMENT EXECUTE FUNCTION impedir_alteracao_razao_caixa();

CREATE TABLE "PRESTACAOEVENTOREEMBOLSO" (
  prestacao_id integer NOT NULL,
  despesa varchar(64) NOT NULL,
  caixa_id integer NOT NULL REFERENCES "CAIXA" (id) ON DELETE RESTRICT,
  reserva_id bigint NOT NULL UNIQUE REFERENCES "CAIXARESERVA" (id) ON DELETE RESTRICT,
  PRIMARY KEY (prestacao_id, despesa, caixa_id),
  FOREIGN KEY (prestacao_id, despesa) REFERENCES "PRESTACAOEVENTOLINHA" ON DELETE RESTRICT
);
CREATE TABLE "PRESTACAOEVENTOANEXO" (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  prestacao_id integer NOT NULL REFERENCES "PRESTACAOEVENTO" (id) ON DELETE RESTRICT,
  usuario_id integer NOT NULL REFERENCES "USUARIO" ("ID_USUARIO") ON DELETE RESTRICT,
  nome text NOT NULL,
  tipo text NOT NULL,
  conteudo bytea NOT NULL CHECK (octet_length(conteudo) BETWEEN 1 AND 8388608),
  criado_em timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX prestacao_evento_anexo_doc ON "PRESTACAOEVENTOANEXO" (prestacao_id, id);
CREATE TRIGGER prestacao_evento_anexo_imutavel BEFORE UPDATE OR DELETE OR TRUNCATE ON "PRESTACAOEVENTOANEXO"
  FOR EACH STATEMENT EXECUTE FUNCTION impedir_alteracao_razao_caixa();

ALTER TABLE "CAIXAOPERACAO" ADD COLUMN prestacao_evento_id integer REFERENCES "PRESTACAOEVENTO" (id) ON DELETE RESTRICT;
CREATE INDEX caixa_operacao_prestacao_evento ON "CAIXAOPERACAO" (prestacao_evento_id) WHERE prestacao_evento_id IS NOT NULL;

CREATE FUNCTION proteger_credito_de_evento() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "PRESTACAOEVENTOCREDITO" WHERE credito_id = OLD."ID_LANCREDITO") THEN
    RAISE EXCEPTION 'Crédito vinculado a uma prestação de evento finalizada' USING ERRCODE = '23503';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER credito_com_origem_evento BEFORE UPDATE OR DELETE ON "LANCREDITO"
  FOR EACH ROW EXECUTE FUNCTION proteger_credito_de_evento();
