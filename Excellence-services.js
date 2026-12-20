'use strict';
(async function () {
  const container = document.querySelector('#servicios .services-catalog');
  if (!container) return;
  const templates = [...container.children].map(node => node.cloneNode(true));
  const notice = document.createElement('p'); notice.setAttribute('role','status');
  notice.textContent = 'Cargando los servicios de Excellence…'; container.replaceChildren(notice);
  try {
    const response = await fetch('https://calyra-app.es/api/index.php/v1/booking/excellence-hair-artist/services', {cache:'no-store'});
    const data = await response.json();
    if (!response.ok || !Array.isArray(data.services)) throw Error('catalog');
    container.replaceChildren();
    if (!data.services.length) { notice.textContent = 'El salón está preparando su catálogo. Contacta con Excellence para consultar sus servicios.'; container.append(notice); }
    data.services.forEach((service,index) => {
      const card = templates[index % templates.length].cloneNode(true);
      card.classList.remove('reveal','reveal-delay','visible');
      card.querySelector('h3').textContent = service.name;
      card.querySelector('.catalog-content > p').textContent = service.description || (service.requires_assessment ? 'Revisamos tus fotos para fijar el tiempo y el precio de este servicio para ti.' : 'Consulta este servicio y sus horarios desde tu perfil.');
      const link = card.querySelector('.catalog-bottom a');
      link.href = 'Acceso-Excellence.html?servicio=' + encodeURIComponent(service.id);
      link.textContent = service.requires_assessment ? 'Solicitar valoración ↗' : 'Pedir cita ↗';
      container.append(card);
    });
  } catch {
    notice.textContent = 'No se pudo cargar el catálogo. Contacta con Excellence para consultar sus servicios.';
    container.replaceChildren(notice);
  }
})();

