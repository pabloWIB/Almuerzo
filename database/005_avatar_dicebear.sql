-- Los avatares de DiceBear («n-10-1-…», ver public/avatar-spec.mjs) no cabían en la
-- regla vieja, que solo aceptaba los 8 colores: guardar el perfil fallaba siempre.
alter table mi_almuerzo.profiles drop constraint if exists profiles_avatar_check;
alter table mi_almuerzo.profiles add constraint profiles_avatar_check check (
  avatar in ('coral','azul','verde','uva','naranja','gris','menta','rosa')
  or avatar ~ '^n(-[0-9]{1,2}){12}$'
);
