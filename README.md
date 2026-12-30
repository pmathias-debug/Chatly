# Chatly

Chatly es una aplicación web de mensajería con conversaciones privadas y grupos. Comparte el sistema de cuentas de Supabase Auth con MathIA, pero mantiene sus conversaciones en tablas independientes `chatly_*`.

## Publicar en GitHub Pages

1. Abre **Settings → Pages** en este repositorio.
2. En **Build and deployment**, selecciona **Deploy from a branch**.
3. Elige la rama `main` y la carpeta `/ (root)), y guarda.
4. En Supabase, abre **Authentication → URL Configuration** y agrega la URL de GitHub Pages de Chatly a **Redirect URLs** (por ejemplo, `https://pmathias-debug.github.io/Chatly/`).
5. Comprueba que los proveedores Google y GitHub estén habilitados en Supabase. Sus OAuth redirect/callback URLs deben seguir apuntando al callback de Supabase que muestra el panel de cada proveedor.

## Base de datos

El proyecto usa las tablas existentes `chatly_profiles`, `chatly_chats`, `chatly_chat_members` y `chatly_messages` del proyecto Supabase compartido con MathIA. No vuelvas a ejecutar el SQL inicial si ya aplicaste la migración.

## Seguridad

- En el navegador solo se usa la clave **publishable** de Supabase. Nunca pongas una `service_role` o una clave secreta en el frontend.
- El acceso a perfiles, chats, miembros y mensajes depende de las políticas RLS de Supabase.
- Las cuentas de MathIA y Chatly son las mismas, pero cada sitio puede pedir iniciar sesión por separado porque usan dominios diferentes.

## Incluye

- Inicio de sesión y registro con correo, Google y GitHub.
- Perfil con nombre y nombre de usuario.
- Conversaciones directas y grupos.
- Mensajes en tiempo real con Supabase Realtime.
- Tema oscuro y claro, adaptable a móvil.

## Próximas mejoras

Adjuntos, imágenes de perfil, notificaciones, búsqueda avanzada, gestión de administradores de grupo, edición y eliminación de mensajes.
