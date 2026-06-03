# Spec y Plan: App Estatica de Revisitas

## Resumen

Crear una app estatica en espanol, hosteable en GitHub Pages, usando HTML/CSS/JavaScript sin framework. Los datos se guardaran localmente en IndexedDB y la app funcionara offline como PWA basica.

La app tendra 4 secciones principales: Inicio, Nueva Persona, Estadisticas y Personas. La experiencia esta optimizada para uso movil en campo.

## Cambios clave

- App estatica sin build obligatorio: `index.html`, `styles.css`, `app.js`, `manifest.webmanifest`, `sw.js`.
- Persistencia con IndexedDB, sin servidor.
- GitHub Pages compatible desde la raiz del repo o carpeta `docs`, segun configuracion final del repo.
- PWA basica con cache de archivos estaticos para uso offline despues de la primera carga.
- Export/import JSON para respaldo y restauracion manual de datos.

## Modelo de datos

### `Person`

- `id`
- `name`
- `house`
- `street`
- `latitude`
- `longitude`
- `gpsAccuracy`
- `notes`
- `createdAt`
- `updatedAt`
- `lastVisitAt`

### `Visit`

- `id`
- `personId`
- `visitedAt`

La nota es solo el estado actual de la persona. El historial de visitas guarda fechas, no snapshots de notas antiguas.

## Comportamiento

### Inicio

- Boton principal para ir rapido al formulario de nueva persona.
- Lista de personas dentro de un radio de 500 m desde la ubicacion actual.
- La app pide GPS actual para ordenar/filtrar cercanas.
- Cada persona cercana muestra nombre, direccion corta, distancia aproximada, ultima visita y boton para registrar revisita rapida.
- La revisita rapida abre una vista compacta para modificar notas si hace falta y guardar la visita.

### Nueva Persona

- El nombre es el unico dato personal obligatorio textual.
- Direccion incluye casa y calle.
- GPS es obligatorio para crear la persona.
- Captura GPS mediante boton "Usar mi ubicacion actual".
- Solo acepta ubicacion si `accuracy <= 25 m`.
- Si la precision no cumple, muestra precision actual y obliga a reintentar; no permite guardar coordenadas imprecisas.
- Al guardar una persona, se registra automaticamente la primera visita.

### Estadisticas

- Datos del mes actual: total de visitas, personas visitadas, personas nuevas, promedio de visitas por dia con actividad.
- Lista de personas sin visitar por 30 dias o mas.
- Accesos rapidos para registrar revisita desde personas atrasadas.

### Personas

- Lista completa con busqueda por nombre/calle.
- Vista/detalle editable de datos de persona.
- Registrar visita manual.
- Editar nota actual.
- Borrar persona con confirmacion explicita; borra tambien todas sus visitas.

### Respaldo

- Exportar JSON con personas y visitas.
- Importar JSON validando estructura minima.
- Importacion debe fusionar por `id`; si existe el mismo `id`, reemplaza con el dato importado mas reciente segun `updatedAt`.

## UX y estados

- Diseno mobile-first, usable con una mano.
- Navegacion por pestanas: Inicio, Nueva, Estadisticas, Personas.
- Mensajes claros para:
  - GPS denegado.
  - GPS sin precision suficiente.
  - IndexedDB no disponible.
  - Sin personas cercanas dentro de 500 m.
  - Sin datos para estadisticas.
- Fechas mostradas en formato local.
- Distancias en metros si son menores a 1 km.

## Test plan

- Crear una persona con GPS valido y confirmar que se registra la primera visita.
- Intentar crear persona con GPS de precision mayor a 25 m y confirmar que se bloquea.
- Verificar que Inicio solo muestra personas dentro de 500 m.
- Registrar revisita rapida y confirmar actualizacion de `lastVisitAt`.
- Editar nota durante revisita y confirmar que queda como nota actual.
- Confirmar estadisticas del mes con varias visitas.
- Confirmar lista de atrasadas con personas sin visitar por 30 dias o mas.
- Borrar persona y confirmar que desaparecen persona y visitas asociadas.
- Exportar, borrar/importar y confirmar restauracion de datos.
- Cargar app offline despues de una primera carga exitosa.

## Supuestos

- La app sera de uso personal en un solo navegador/dispositivo, con respaldo manual JSON para mover datos.
- No habra autenticacion ni sincronizacion en v1.
- No se usara mapa en v1; las coordenadas se capturan con GPS del navegador.
- Personas sin GPS valido no se pueden crear.
- El radio de cercania queda fijo en 500 m para v1.
