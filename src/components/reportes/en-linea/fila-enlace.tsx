"use client";

import type { ReactNode } from "react";

/** Renglón que, al tocarlo en cualquier parte, lleva al bloque `destino` (id). El nombre de la fila lleva además su propio enlace, para teclado y lectores de pantalla. */
export function FilaEnlace({ destino, children }: { destino?: string; children: ReactNode }) {
  if (!destino) return <tr>{children}</tr>;
  return (
    <tr onClick={() => document.getElementById(destino)?.scrollIntoView()} className="cursor-pointer hover:bg-(--row-hover)">
      {children}
    </tr>
  );
}
