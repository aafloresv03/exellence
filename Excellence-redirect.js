'use strict';
const allowed=['index.html','Excellence-Hair-Artists.html','Acceso-Excellence.html','Perfil-Excellence.html'];
const name=location.pathname.split('/').pop();
const target=new URL(allowed.includes(name)?name:'index.html','https://calyra-app.es/excellence/');
target.search=location.search;target.hash=location.hash;
try{sessionStorage.removeItem('excellence-session')}catch{}
location.replace(target.href);
