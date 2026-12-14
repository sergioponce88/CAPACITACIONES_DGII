import { ESTADOS_CURSO, ESTADOS_INSC } from '@/lib/catalogos';

export function EstadoCurso({ estado }: { estado: string }) {
  const e = ESTADOS_CURSO[estado] ?? { texto: estado, clase: 'gris' };
  return <span className={`etiqueta ${e.clase}`}>{e.texto}</span>;
}

export function EstadoInsc({ estado }: { estado: string }) {
  const e = ESTADOS_INSC[estado] ?? { texto: estado, clase: 'gris' };
  return <span className={`etiqueta ${e.clase}`}>{e.texto}</span>;
}

export function Caracter({ valor }: { valor: string }) {
  return <span className={`etiqueta ${valor === 'Obligatorio' ? 'violeta' : 'ok'}`}>{valor}</span>;
}
