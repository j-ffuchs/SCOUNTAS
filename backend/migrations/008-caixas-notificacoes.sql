CREATE UNIQUE INDEX notificacao_caixa_origem_unica ON "NOTIFICACAO_CREDITO"
  ("NTC_FK_USUARIO", ("NTC_DADOS"->>'chaveCaixa'))
  WHERE "NTC_DADOS" ? 'chaveCaixa';
