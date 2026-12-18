import React, { useEffect, useState } from 'react';
import axios from 'axios';
import montarCabecalhoRelatorio from './montarCabecalhoRelatorio';

export default function CabecalhoRelatorio({ titulo, onReady }) {
  const [grupo, setGrupo] = useState({ nome: '', numeral: '', cnpj: '', endereco: '', temLogo: false });
  const [logos, setLogos] = useState({});

  useEffect(() => {
    let ativo = true;
    const urls = [];
    async function carregarLogo(caminho) {
      const imagem = await axios.get(caminho, { responseType: 'blob' });
      if (!ativo || !imagem.data?.size) return '';
      const url = URL.createObjectURL(imagem.data);
      urls.push(url);
      if (onReady) {
        const preloaded = new Image();
        preloaded.src = url;
        if (preloaded.decode) await preloaded.decode().catch(() => {});
      }
      return url;
    }
    axios.get('/api/grupo')
      .then(async ({ data }) => {
        if (!ativo) return;
        setGrupo(data);
        const [logo, ueb] = await Promise.allSettled([
          data.temLogo ? carregarLogo('/api/grupo/logo') : '',
          data.temLogoUeb ? carregarLogo('/api/grupo/logo-ueb') : '',
        ]);
        if (ativo) setLogos({ logoUrl: logo.value, logoUebUrl: ueb.value });
      })
      .catch(() => {})
      .finally(() => { if (ativo) onReady?.(true); });
    return () => {
      ativo = false;
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [onReady]);

  return montarCabecalhoRelatorio(React.createElement, {
    titulo, grupo, ...logos, emitido: new Date().toLocaleString('pt-BR'),
  });
}
