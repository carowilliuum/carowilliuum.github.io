import { rooms, zoneAt } from './navigation.mjs?v=7.3';

// Plan units are 20 per scene unit. Origin in the SVG is at (92,76).
const project = ([x, , z]) => [92 - 20 * x, 76 - 20 * z];
const zones = [
  'M0 0H102V80H0Z', 'M0 80H46V137H0Z', 'M46 80H102V138H46Z',
  'M144 83H186V141H144Z', 'M102 0H182V83H144V66H102Z',
  'M102 66H144V103H102Z', 'M102 103H144V141H102Z'
];
const layout = `
  <svg class="plan" aria-hidden="true" viewBox="-3 -3 192 152">
    <g class="zones" fill="currentColor">${zones.map(d => '<path d="' + d + '"/>').join('')}</g>
    <g fill="currentColor" opacity=".44">
      <path d="M9 7H68V21H25V43H9Z"/><rect x="5" y="50" width="8" height="18" rx="1"/>
      <rect x="34" y="34" width="20" height="13" rx="6"/><rect x="30" y="73" width="31" height="4"/>
      <rect x="16" y="98" width="15" height="25" rx="2"/>
      <path d="M51 84H98V99H79V90H51ZM51 127H98V134H51Z"/>
      <path d="M107 127H125V137H107ZM130 108H140V137H130Z"/>
      <rect x="134" y="15" width="43" height="34" rx="2"/>
      <path d="M149 123H182V136H149ZM170 87H182V102H170Z"/>
    </g>
    <g fill="none" stroke="currentColor" stroke-width="3">
      <path d="M86 0H0V137H46V138H102V141H118M131 141H144V141H186V83H182V0H99"/>
      <path d="M102 0V63M102 79V103M102 123V141M0 80H12M40 80H102M46 80V101M46 123V137M102 66H106M122 66H144V85M144 103V141M144 83H182M102 103H106M123 103H144"/>
    </g>
    <g class="viewer-dot">
      <path d="M0 0-13-22Q0-29 13-22Z" fill="#ffb18a" opacity=".68"/>
      <circle r="7" fill="#ff8657" stroke="#fffaf0" stroke-width="3"/>
    </g>
  </svg>`;

export function makePlan(select) {
  const small = document.querySelector('#small-plan');
  const large = document.querySelector('#large-plan');
  const list = document.querySelector('#rooms');
  small.innerHTML = large.innerHTML = layout;
  const maps = [small, large].map(el => ({
    dot: el.querySelector('.viewer-dot'), zones: [...el.querySelector('.zones').children]
  }));
  // Place the numbered buttons at room centers, leaving doorways clear.
  const anchors = [[49, 50], [22, 108], [74, 112], [164, 114], [142, 35]];
  const buttons = rooms.map(({name}, i) => {
    const label = document.createElement('button');
    const pin = document.createElement('button');
    label.innerHTML = '<small>0' + (i+1) + '</small>' + name;
    pin.innerHTML = '<span>' + (i+1) + '</span>';
    pin.setAttribute('aria-label', 'Walk to ' + name);
    const [x, y] = anchors[i];
    pin.style.left = `calc(18px + (100% - 36px) * ${(x+3)/192})`;
    pin.style.top = `calc(18px + (100% - 36px) * ${(y+3)/152})`;
    pin.onclick = label.onclick = () => select(i);
    large.append(pin);
    list.append(label);
    return [pin, label];
  });
  let active = -1;
  return ({position, yaw}) => {
    const index = zoneAt(position);
    const [x, y] = project(position);
    for (const {dot, zones} of maps) {
      if (index !== active) zones.forEach((zone, i) => zone.setAttribute('opacity', i === index ? .34 : .055));
      dot.setAttribute('transform', `translate(${x} ${y}) rotate(${180 + yaw * 180 / Math.PI})`);
    }
    if (index !== active) {
      buttons.forEach((pair, i) => pair.forEach(el => el.setAttribute('aria-current', String(i === index))));
      active = index;
    }
  };
}
