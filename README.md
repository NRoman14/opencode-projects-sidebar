# Proyectos y conversaciones para OpenCode

Panel de navegación que agrupa conversaciones por proyecto, incluidos sus worktrees, con favoritos, alias, búsqueda y acciones de gestión.

## Características

- Agrupación de conversaciones principales no archivadas por identidad de proyecto.
- Favoritos de proyectos y conversaciones, alias locales y orden por actividad o nombre.
- Búsqueda por título, proyecto o ruta y filtro por identidad de proyecto.
- Renombrado de conversaciones y eliminación con confirmación.
- Diálogo de proyectos con Borrar, Ocultar y Cancelar: eliminación real de conversaciones o retirada recuperable del panel.

## Requisitos

- OpenCode **2.6.4**.
- Node.js 24 o posterior para las pruebas de lógica; Node.js 26.4 o posterior para el runtime Node de OpenTUI.
- Bun 1.3.14 o posterior para el runtime de terminal y sus pruebas.
- Requiere el plugin `panel-manager` activo para presentar su panel. Cada paquete puede instalarse en una ruta independiente.

## Instalación

Desde la raíz del repositorio:

```sh
npm ci
```

Añade la ruta absoluta del repositorio a la lista `plugins` de `cli.json` en el directorio de configuración de OpenCode, sin sustituir las entradas existentes:

```json
{
  "plugins": [
    {
      "package": "C:/plugins/proyectos-sidebar"
    }
  ]
}
```

Sustituye la ruta del ejemplo por la ubicación real y reinicia OpenCode. La extensión puede activarse o desactivarse desde `/plugins`.

## Uso

| Control | Acción |
| --- | --- |
| `/proyectos` o Ctrl+X, P | Mostrar o enfocar el panel; ocultarlo si ya tiene el foco. |
| `/proyectos-buscar` | Buscar en los metadatos cargados. |
| `/proyectos-filtrar` | Seleccionar un proyecto como filtro. |
| `/proyectos-config` | Abrir preferencias. |
| Enter / Espacio | Abrir una conversación / plegar un proyecto. |
| F / R / Supr | Favorito / renombrar / abrir el diálogo para borrar. |
| F5 / Escape | Actualizar / volver al chat. |

## Funcionamiento

Los alias, favoritos, proyectos retirados y grupos plegados se conservan en el almacenamiento del plugin. Las búsquedas y filtros son temporales y no incluyen el contenido de los mensajes. Al pulsar Supr sobre un proyecto o elegir Borrar… en su menú, aparece «¿Seguro que desea borrar?» con tres opciones. Cancelar está seleccionado inicialmente; Escape también cancela.

- **Borrar** elimina sus conversaciones de OpenCode, incluidas las archivadas y las de sus worktrees, y retira el proyecto del panel. Conserva la carpeta y el código. No se puede deshacer; recuperar el proyecto no recupera las conversaciones borradas.
- **Ocultar** retira el proyecto del panel conservando conversaciones y archivos. Puede recuperarse desde Opciones → Proyectos quitados.
- **Cancelar** conserva todo sin cambios.

El borrado comprueba que las conversaciones y sus subagentes no estén respondiendo. Si una eliminación falla, informa del avance y mantiene el proyecto visible para revisar las conversaciones restantes. Eliminar una conversación individual conserva su confirmación propia.

Los títulos se recortan al final. Las acciones usan glifos monocromos de Nerd Font; se recomienda una fuente compatible. La distribución y el tamaño del panel pertenecen al gestor de paneles.

## Compatibilidad y límites

La actualización consulta metadatos del servidor de OpenCode. Si falla una lectura conserva la última lista completa. No ofrece eliminación del registro de proyecto del servidor.

## Desarrollo

```sh
npm test
npm run typecheck
```

Las pruebas de lógica no sustituyen la comprobación interactiva en OpenCode. Cualquier cambio en adaptadores internos requiere verificar la versión del host y el ciclo de activación y descarga.
