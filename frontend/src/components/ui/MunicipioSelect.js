import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Autocomplete, TextField, createFilterOptions } from '@mui/material';
import { FilterTextField } from 'shared/components/filters';

let carregamento;
const rotulo = (item) => `${item.nome}/${item.uf}`;
const filtrar = createFilterOptions({ limit: 80, stringify: (item) => `${rotulo(item)} ${item.id}` });

export default function MunicipioSelect({ label = 'Município / UF', value, onChange, disabled, required = false,
  multiple = false, filtro = false }) {
  const [catalogo, setCatalogo] = useState(null);
  const [erro, setErro] = useState(false);
  useEffect(() => {
    let ativo = true;
    carregamento ||= axios.get('/api/municipios').then(({ data }) => data).catch((error) => {
      carregamento = null;
      throw error;
    });
    carregamento.then((itens) => { if (ativo) setCatalogo(itens); }).catch(() => { if (ativo) setErro(true); });
    return () => { ativo = false; };
  }, []);

  const itens = catalogo || [];
  const selecionados = multiple ? (value || []).map((id) => itens.find((item) => item.id === id)).filter(Boolean)
    : itens.find((item) => item.id === value) || null;
  const Campo = filtro ? FilterTextField : TextField;
  return <Autocomplete multiple={multiple} size="small" fullWidth disabled={disabled || erro}
    options={itens} value={selecionados} loading={!catalogo && !erro} filterOptions={filtrar}
    getOptionLabel={rotulo} getOptionKey={(item) => item.id} isOptionEqualToValue={(a, b) => a.id === b.id}
    onChange={(_, item) => onChange(multiple ? item.map(({ id }) => id) : item?.id ?? null)}
    renderInput={(props) => <Campo {...props} label={label} required={required} error={erro}
      helperText={erro ? 'Catálogo de municípios indisponível.' : undefined} />} />;
}
