// Vector character. Each instance owns its paint servers so the six palettes can coexist.
let petSequence=0
function petArt(index){
  const palette=[
    ['#c7ddff','#839fff','#5666e3','#343795'],
    ['#c6fff7','#63dfca','#289caa','#186277'],
    ['#ffdae9','#fe9cc6','#d461a2','#833d80'],
    ['#fff0bf','#ffbc67','#ef814e','#984449'],
    ['#f4e0ff','#c691ff','#925fe5','#513099'],
    ['#f0ffd6','#a4e799','#53b379','#267458']
  ][index]
  const [light,base,shade,deep]=palette, id='echo'+(++petSequence)
  const body='url(#'+id+'coat)',dark='#111939'
  const accessory=[
    '',
    '<path d="M66 68V42Q66 9 103 9H148Q178 9 178 42V69Z" fill="#41b7af"/><path d="M75 50H175" stroke="#2a978f" stroke-width="17"/><rect x="55" y="56" width="141" height="19" rx="9" fill="#86f1d9"/><path d="M121 22L125 31 133 35 125 39 121 48 117 39 109 35 117 31Z" stroke="none" fill="#fffecb"/>',
    '<path d="M180 16Q183 9 187 16L197 37 220 41Q227 42 222 49L205 65 209 89Q210 96 203 93L182 82 161 93Q154 96 155 89L159 65 142 49Q137 42 144 41L167 37Z" fill="#ffcf62"/><path d="M161 48L175 45 182 30" stroke="#fff3ab" fill="none"/>',
    '<path d="M48 82Q42 12 54 19L100 48H144L189 18Q200 12 192 85" fill="'+base+'"/><path d="M62 63L59 36 86 55M157 53L182 36 179 62" fill="#ff886a" stroke="none"/>',
    '<path d="M180 34Q221 71 181 100Q204 103 219 78Q228 49 180 34Z" fill="#ffecad"/>',
    '<path d="M112 43Q82 43 79 14Q114 10 121 36Q132 7 165 12Q163 44 123 46" fill="#81e098"/>'
  ][index]
  return `<svg class="companion" data-pet="${index}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 284" fill="${body}" stroke="${dark}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">
  <defs>
    <linearGradient id="${id}coat" x1=".33" y1="0" x2=".59" y2="1">
      <stop stop-color="${light}"/><stop offset=".27" stop-color="${base}"/><stop offset=".69" stop-color="${base}"/><stop offset=".93" stop-color="${shade}"/><stop offset="1" stop-color="${deep}"/>
    </linearGradient>
    <linearGradient id="${id}glass" x2=".22" y2="1">
      <stop stop-color="#343f70"/><stop offset=".5" stop-color="#1a2551"/><stop offset="1" stop-color="#101c40"/>
    </linearGradient>
  </defs>
  <g class="pet-feet">
    <path d="M84 233V256Q84 264 94 264H106Q115 264 115 256V234M126 234V256Q126 264 135 264H148Q156 264 156 256V233"/>
    <path d="M91 252H105M134 252H148" stroke="${light}" stroke-width="4"/>
  </g>
  <g class="pet-hand left-hand"><path d="M91 187Q65 192 57 223Q53 240 68 241Q79 242 94 218Z"/><path d="M67 219L74 207" stroke="${light}" stroke-width="4"/></g>
  <g class="pet-hand right-hand"><path d="M149 187Q175 192 183 223Q187 240 172 241Q161 242 146 218Z"/><path d="M172 219L165 207" stroke="${light}" stroke-width="4"/></g>
  <path d="M89 179Q69 205 77 230Q82 245 103 245H137Q158 245 163 230Q171 205 151 179Z"/>
  <path d="M85 199Q119 207 155 199" stroke="${shade}" stroke-width="8" fill="none"/>
  <path d="M103 211L112 219 103 227M121 224H137" fill="none" stroke="#d8ffff" stroke-width="6"/>
  <g class="pet-head">
    <path d="M67 61C67 23 114 3 145 34C169 19 188 41 188 68C221 76 232 115 207 141C209 168 189 191 157 191H83C51 191 31 169 33 141C2 107 25 60 67 61Z"/>
    <path d="M26 111C31 146 56 146 63 148C62 168 78 176 99 176H153Q191 176 197 144L212 130Q209 137 204 141Q203 188 158 188H83Q38 188 36 140Q27 129 26 111" fill="${shade}" stroke="none" opacity=".7"/>
    <path d="M68 61Q68 74 77 81M145 34Q135 41 131 48M188 68Q180 65 173 66" fill="none" stroke="${shade}" opacity=".55" stroke-width="6"/>
    <path d="M78 50Q86 31 108 30M35 93Q40 80 54 75M154 40L161 39" stroke="white" stroke-width="7" opacity=".79" fill="none"/>
    <circle cx="118" cy="31" r="3.8" fill="#fff" stroke="none"/>
    <rect x="58" y="84" width="126" height="84" rx="26" fill="${shade}" stroke="none"/>
    <rect x="60" y="88" width="122" height="76" rx="22" fill="url(#${id}glass)"/>
    <path d="M69 109Q71 96 84 96H146" stroke="#7d95dd" opacity=".5" stroke-width="3" fill="none"/>
    <g class="pet-led" stroke="#c8ffff" fill="none" stroke-width="8">
      <g class="pet-gaze"><path d="M92 112L107 126 92 140"/><path class="cursor" d="M132 138H154"/></g>
      <g class="pet-talk">${[6,15,25,18,8].map((h,i)=>'<path style="--a:'+(-.18*i)+'s" stroke-width="4.4" d="M'+(130+i*6)+' '+(126-h/2)+'v'+h+'"/>').join('')}</g>
      <g class="pet-think">${[0,1,2].map(i=>'<circle style="--a:'+(-.63+i*.16)+'s" cx="'+(101+i*20)+'" cy="127" r="5" fill="#c8ffff" stroke="none"/>').join('')}</g>
    </g>
    ${accessory}
  </g></svg>`
}
