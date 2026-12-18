CREATE TABLE "ATIVIDADESECAO" (
  atividade_id integer NOT NULL REFERENCES "ATIVIDADE" ("ID_ATIVIDADE") ON DELETE CASCADE,
  secao_id integer NOT NULL REFERENCES "SESSAO" ("ID_SESSAO") ON DELETE RESTRICT,
  organizadora boolean NOT NULL DEFAULT false,
  participa_financeiramente boolean NOT NULL DEFAULT true,
  responsavel_id integer REFERENCES "USUARIO" ("ID_USUARIO") ON DELETE RESTRICT,
  participantes integer CHECK (participantes >= 0),
  convidados integer CHECK (convidados >= 0),
  observacoes text,
  PRIMARY KEY (atividade_id, secao_id)
);
CREATE UNIQUE INDEX atividade_secao_organizadora ON "ATIVIDADESECAO" (atividade_id) WHERE organizadora;
CREATE INDEX atividade_secao_busca ON "ATIVIDADESECAO" (secao_id, atividade_id);

CREATE FUNCTION sincronizar_atividade_secao() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."ATI_FK_SESSAO" = OLD."ATI_FK_SESSAO" THEN
      RETURN NEW;
    END IF;
    IF EXISTS (
      SELECT 1 FROM "ATIVIDADESECAO"
      WHERE atividade_id = NEW."ID_ATIVIDADE" AND secao_id <> OLD."ATI_FK_SESSAO"
    ) THEN
      UPDATE "ATIVIDADESECAO" SET organizadora = false
      WHERE atividade_id = NEW."ID_ATIVIDADE" AND organizadora;
    ELSE
      DELETE FROM "ATIVIDADESECAO"
      WHERE atividade_id = NEW."ID_ATIVIDADE" AND secao_id = OLD."ATI_FK_SESSAO";
    END IF;
  END IF;
  INSERT INTO "ATIVIDADESECAO" (atividade_id, secao_id, organizadora)
  VALUES (NEW."ID_ATIVIDADE", NEW."ATI_FK_SESSAO", true)
  ON CONFLICT (atividade_id, secao_id) DO UPDATE SET organizadora = true;
  RETURN NEW;
END
$$;
CREATE TRIGGER atividade_sincroniza_secao AFTER INSERT OR UPDATE OF "ATI_FK_SESSAO" ON "ATIVIDADE"
  FOR EACH ROW EXECUTE FUNCTION sincronizar_atividade_secao();

INSERT INTO "ATIVIDADESECAO" (atividade_id, secao_id, organizadora)
SELECT "ID_ATIVIDADE", "ATI_FK_SESSAO", true FROM "ATIVIDADE";
