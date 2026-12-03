# Barro Ana Lucía – Pedidos, muestras y catálogo

App instalable en Android (igual que la del salón). Sirve para llevar muestras y pedidos de artículos de barro, cada uno con **foto y medida**, junto con el **historial de comentarios del cliente**, el inventario, los cobros y un **catálogo para enviar por WhatsApp**.

## Cómo se usa (flujo con hoteles)
1. **Muestra (🧪)**: con el botón ＋ se registra a qué hotel se le lleva la muestra. Por cada pieza se pone la medida, el precio y una **foto de esa pieza**, más los detalles (color, acabado, grosor…).
2. **Comentarios del cliente**: dentro de la muestra se anota lo que dijo el cliente, por ejemplo "quieren el borde más grueso", con foto si hace falta. Queda con fecha, como un historial.
3. **Estado**: Por enviar → Enviada → Aprobada o Rechazada.
4. **Convertir en pedido (📦)**: si la aprueban, un botón crea el pedido con las mismas fotos y medidas. Solo hay que ajustar cantidades y precios.
5. **Pedido**: Cotizado → Confirmado → En producción → Listo → Entregado. Al marcarlo **Entregado**, las existencias bajan solas.
6. **Pagos**: se registran anticipos y abonos, y la app muestra el saldo.
7. **Enviar por WhatsApp**: cada muestra o pedido se convierte en una imagen con las fotos, medidas y totales, lista para mandar al cliente.

## Secciones
- **Inicio**: entregas próximas, muestras sin respuesta, lo entregado en el mes, lo que falta por cobrar y los artículos con poco inventario.
- **Pedidos**: filtros (en curso, muestras, en producción, por cobrar, entregados) y buscador por hotel, número o artículo.
- **Productos**: catálogo con foto y **varias medidas por artículo**, cada una con su precio, costo y existencias. Al abrir un artículo se ve su **historial**: a qué hoteles se mostró o vendió, en qué medida y qué comentaron.
- **Clientes**: los hoteles, con su contacto, su historial y lo que deben.
- **Más**:
  - **Catálogo por WhatsApp**: se eligen los artículos y se crea una portada más una imagen por artículo, con foto, medidas y precios (los precios se pueden ocultar).
  - **Reportes**: ventas de los últimos 6 meses, ganancia aproximada, lo más vendido, % de muestras aprobadas y quién debe.
  - **Ajustes**: nombre del negocio, dueña, teléfono que sale en el catálogo y alerta de poco inventario.
  - **Respaldo**: un archivo con todo, **incluidas las fotos**.

## Antes de entregarla
- Viene con **datos de ejemplo**. Para empezar en limpio: **Más → Respaldo → Borrar todo**.
- En **Más → Ajustes**, pon el teléfono de Ana Lucía para que salga en el catálogo.

## Publicarla e instalarla
Es el mismo proceso que con *mi-salon*:
1. En GitHub, crea un repositorio nuevo (por ejemplo `barro`) y sube **todo el contenido** de esta carpeta, con la carpeta `icons` dentro.
2. En **Settings → Pages**, elige la rama `main` y la carpeta `/ (root)`, y guarda.
3. El enlace queda así: `https://mario-apps.github.io/barro/`
4. En el teléfono, ábrelo en **Chrome**, toca ⋮ y luego **"Instalar y crear acceso directo" → Instalar**.

## Importante
- Los datos y las fotos se guardan **solo en ese teléfono**. Hay que hacer un **respaldo** seguido (cada semana) y mandárselo por WhatsApp o guardarlo en Drive.
- Las fotos se reducen automáticamente para no llenar el teléfono.
