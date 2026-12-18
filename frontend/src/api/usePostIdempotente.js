import { useRef } from 'react';
import axios from 'axios';

export default function usePostIdempotente() {
  const pendentes = useRef(new Map());

  return async (url, payload) => {
    const assinatura = JSON.stringify([url, payload]);
    let chave = pendentes.current.get(assinatura);
    if (!chave) {
      const bytes = window.crypto.getRandomValues(new Uint8Array(16));
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
      chave = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
      pendentes.current.set(assinatura, chave);
    }
    const resposta = await axios.post(url, payload, { headers: { 'Idempotency-Key': chave } });
    pendentes.current.delete(assinatura);
    return resposta;
  };
}
