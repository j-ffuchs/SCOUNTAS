CREATE TABLE "CAIXADOCUMENTO" (
  id uuid PRIMARY KEY REFERENCES "CAIXAOPERACAO" (id) ON DELETE RESTRICT,
  numero integer GENERATED ALWAYS AS IDENTITY UNIQUE,
  tipo text NOT NULL CHECK (tipo IN ('DOACAO', 'SOLICITACAO', 'TRANSFERENCIA')),
  situacao text NOT NULL CHECK (
    (tipo = 'DOACAO' AND situacao IN ('ABERTA', 'CONFIRMADA', 'REJEITADA', 'CANCELADA', 'ESTORNADA'))
    OR (tipo = 'SOLICITACAO' AND situacao IN ('ABERTA', 'AUTORIZADA', 'REJEITADA', 'BAIXADA', 'CANCELADA', 'ESTORNADA'))
    OR (tipo = 'TRANSFERENCIA' AND situacao IN ('EFETIVADA', 'ESTORNADA'))
  ),
  secao_id integer REFERENCES "SESSAO" ("ID_SESSAO") ON DELETE RESTRICT,
  origem_caixa_id integer REFERENCES "CAIXA" (id) ON DELETE RESTRICT,
  finalidade text NOT NULL CHECK (length(finalidade) BETWEEN 1 AND 240),
  valor numeric(14, 2) NOT NULL CHECK (valor > 0),
  dados jsonb NOT NULL DEFAULT '{}',
  baixa_id uuid UNIQUE REFERENCES "CAIXAOPERACAO" (id) ON DELETE RESTRICT,
  prazo date,
  CHECK ((tipo = 'SOLICITACAO') = (secao_id IS NOT NULL)),
  CHECK ((tipo = 'TRANSFERENCIA') = (origem_caixa_id IS NOT NULL))
);
CREATE INDEX caixa_documento_tipo_numero ON "CAIXADOCUMENTO" (tipo, numero DESC);
CREATE INDEX caixa_documento_secao ON "CAIXADOCUMENTO" (secao_id);

CREATE TABLE "CAIXADOCUMENTOITEM" (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  documento_id uuid NOT NULL REFERENCES "CAIXADOCUMENTO" (id) ON DELETE RESTRICT,
  caixa_id integer NOT NULL REFERENCES "CAIXA" (id) ON DELETE RESTRICT,
  valor numeric(14, 2) NOT NULL CHECK (valor > 0),
  restricao_id uuid REFERENCES "CAIXADOCUMENTO" (id) ON DELETE RESTRICT,
  reserva_id bigint UNIQUE REFERENCES "CAIXARESERVA" (id) ON DELETE RESTRICT,
  utilizado numeric(14, 2) NOT NULL DEFAULT 0 CHECK (utilizado >= 0),
  devolvido numeric(14, 2) NOT NULL DEFAULT 0 CHECK (devolvido >= 0),
  CHECK (utilizado + devolvido <= valor)
);
CREATE INDEX caixa_documento_item_doc ON "CAIXADOCUMENTOITEM" (documento_id);
CREATE UNIQUE INDEX caixa_documento_item_livre ON "CAIXADOCUMENTOITEM" (documento_id, caixa_id) WHERE restricao_id IS NULL;
CREATE UNIQUE INDEX caixa_documento_item_vinculado ON "CAIXADOCUMENTOITEM" (documento_id, caixa_id, restricao_id)
  WHERE restricao_id IS NOT NULL;

CREATE TABLE "CAIXADOCUMENTOHISTORICO" (
  operacao_id uuid PRIMARY KEY REFERENCES "CAIXAOPERACAO" (id) ON DELETE RESTRICT,
  documento_id uuid NOT NULL REFERENCES "CAIXADOCUMENTO" (id) ON DELETE RESTRICT,
  anterior text,
  situacao text NOT NULL
);
CREATE INDEX caixa_documento_historico_doc ON "CAIXADOCUMENTOHISTORICO" (documento_id);
CREATE TRIGGER caixa_documento_historico_imutavel BEFORE UPDATE OR DELETE OR TRUNCATE ON "CAIXADOCUMENTOHISTORICO"
  FOR EACH STATEMENT EXECUTE FUNCTION impedir_alteracao_razao_caixa();

ALTER TABLE "CAIXAMOVIMENTACAO" ADD COLUMN restricao_id uuid REFERENCES "CAIXADOCUMENTO" (id) ON DELETE RESTRICT;
ALTER TABLE "CAIXARESERVA" ADD COLUMN restricao_id uuid REFERENCES "CAIXADOCUMENTO" (id) ON DELETE RESTRICT;
CREATE INDEX caixa_movimento_restricao ON "CAIXAMOVIMENTACAO" (caixa_id, restricao_id);
CREATE INDEX caixa_reserva_restricao ON "CAIXARESERVA" (caixa_id, restricao_id);

CREATE TABLE "CAIXAANEXO" (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  documento_id uuid NOT NULL REFERENCES "CAIXADOCUMENTO" (id) ON DELETE RESTRICT,
  usuario_id integer NOT NULL REFERENCES "USUARIO" ("ID_USUARIO") ON DELETE RESTRICT,
  nome text NOT NULL,
  tipo text NOT NULL,
  tamanho integer NOT NULL CHECK (tamanho BETWEEN 1 AND 8388608),
  conteudo bytea NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (octet_length(conteudo) = tamanho)
);
CREATE INDEX caixa_anexo_documento ON "CAIXAANEXO" (documento_id);
CREATE TRIGGER caixa_anexo_imutavel BEFORE UPDATE OR DELETE OR TRUNCATE ON "CAIXAANEXO"
  FOR EACH STATEMENT EXECUTE FUNCTION impedir_alteracao_razao_caixa();
