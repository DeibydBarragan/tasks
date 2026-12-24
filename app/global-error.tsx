"use client";
export default function GlobalError({ retry }: { retry: () => void }) {
  return (
    <html lang="es">
      <body>
        <main role="alert">
          <h1>Tasks</h1>
          <p>No se pudo cargar la aplicación.</p>
          <button onClick={retry}>Reintentar</button>
        </main>
      </body>
    </html>
  );
}
