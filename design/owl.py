# Generates SVG markup for "Pip", Ponder's owl mascot, in different states.
O="#d9822b"; OD="#b86a1c"; BELLY="#fbead6"; BEAK="#f3b63f"; INK="#1b1d22"; BLUSH="#f29a8a"

def eyes(kind):
    if kind=="open":
        return f'''<g class="eyes"><circle cx="78" cy="88" r="17" fill="#fff"/><circle cx="122" cy="88" r="17" fill="#fff"/>
        <circle class="pupil" cx="81" cy="90" r="8.5" fill="{INK}"/><circle class="pupil" cx="125" cy="90" r="8.5" fill="{INK}"/>
        <circle cx="84" cy="86" r="2.6" fill="#fff"/><circle cx="128" cy="86" r="2.6" fill="#fff"/></g>'''
    if kind=="side":
        return f'''<g class="eyes"><circle cx="78" cy="88" r="17" fill="#fff"/><circle cx="122" cy="88" r="17" fill="#fff"/>
        <circle cx="70" cy="92" r="8.5" fill="{INK}"/><circle cx="114" cy="92" r="8.5" fill="{INK}"/>
        <circle cx="72" cy="88" r="2.6" fill="#fff"/><circle cx="116" cy="88" r="2.6" fill="#fff"/></g>'''
    if kind=="up":
        return f'''<g class="eyes"><circle cx="78" cy="88" r="17" fill="#fff"/><circle cx="122" cy="88" r="17" fill="#fff"/>
        <circle cx="84" cy="79" r="8.5" fill="{INK}"/><circle cx="128" cy="79" r="8.5" fill="{INK}"/>
        <circle cx="86" cy="76" r="2.6" fill="#fff"/><circle cx="130" cy="76" r="2.6" fill="#fff"/></g>'''
    if kind=="happy":
        return f'''<g class="eyes" fill="none" stroke="{INK}" stroke-width="5" stroke-linecap="round">
        <path d="M66 92 Q78 76 90 92"/><path d="M110 92 Q122 76 134 92"/></g>'''
    if kind=="closed":
        return f'''<g class="eyes" fill="none" stroke="{INK}" stroke-width="4.5" stroke-linecap="round">
        <path d="M67 88 Q78 97 89 88"/><path d="M111 88 Q122 97 133 88"/></g>'''

def owl(eye="open", wing="down", extra="", tilt=0, scale=1.0, cls=""):
    lw = '<path class="wingL" d="M38 118 Q22 150 46 172 Q52 146 50 120 Z" fill="%s"/>'%OD
    rw = '<path class="wingR" d="M162 118 Q178 150 154 172 Q148 146 150 120 Z" fill="%s"/>'%OD
    if wing=="up":
        lw='<path class="wingL" d="M44 122 Q10 104 14 74 Q36 92 54 118 Z" fill="%s"/>'%OD
        rw='<path class="wingR" d="M156 122 Q190 104 186 74 Q164 92 146 118 Z" fill="%s"/>'%OD
    if wing=="raise":
        rw='<path class="wingR" d="M156 120 Q188 100 184 70 Q166 90 146 116 Z" fill="%s"/>'%OD
    return f'''<svg class="{cls}" viewBox="0 0 200 220" width="{200*scale}" height="{220*scale}" xmlns="http://www.w3.org/2000/svg">
  <ellipse cx="100" cy="208" rx="52" ry="7" fill="#000" opacity=".08" class="shadow"/>
  <g class="owlbody" transform="rotate({tilt} 100 140)">
    {lw}{rw}
    <path d="M58 52 L48 22 L80 44 Z" fill="{O}"/><path d="M142 52 L152 22 L120 44 Z" fill="{O}"/>
    <path d="M100 36 C150 36 168 80 166 128 C164 178 136 200 100 200 C64 200 36 178 34 128 C32 80 50 36 100 36 Z" fill="{O}"/>
    <path d="M100 104 C132 104 146 132 144 158 C142 184 124 194 100 194 C76 194 58 184 56 158 C54 132 68 104 100 104 Z" fill="{BELLY}"/>
    <g fill="{O}" opacity=".35"><path d="M86 140 q6 6 12 0"/><path d="M102 140 q6 6 12 0"/><path d="M94 156 q6 6 12 0"/><path d="M78 156 q6 6 12 0" /><path d="M110 156 q6 6 12 0"/></g>
    <ellipse cx="100" cy="88" rx="50" ry="34" fill="#f6e3cb"/>
    {eyes(eye)}
    <ellipse cx="62" cy="108" rx="8" ry="4.5" fill="{BLUSH}" opacity=".7"/><ellipse cx="138" cy="108" rx="8" ry="4.5" fill="{BLUSH}" opacity=".7"/>
    <path d="M92 104 L108 104 L100 117 Z" fill="{BEAK}"/>
    <g fill="{BEAK}"><ellipse cx="84" cy="200" rx="9" ry="5"/><ellipse cx="116" cy="200" rx="9" ry="5"/></g>
  </g>
  {extra}
</svg>'''

QMARK=f'''<g class="qbubble"><circle cx="172" cy="34" r="24" fill="#fff" stroke="{O}" stroke-width="3"/><circle cx="150" cy="56" r="5" fill="#fff" stroke="{O}" stroke-width="2.5"/>
<text x="172" y="44" font-family="Inter,sans-serif" font-weight="800" font-size="30" text-anchor="middle" fill="{O}">?</text></g>'''
DOTS=f'''<g class="dots" fill="{INK}" opacity=".55"><circle cx="150" cy="30" r="5"/><circle cx="166" cy="22" r="6"/><circle cx="184" cy="12" r="7"/></g>'''
SPARK=f'''<g class="spark" fill="{BEAK}"><path d="M20 30 l4 10 10 4 -10 4 -4 10 -4 -10 -10 -4 10 -4z"/><path d="M178 20 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3z"/><path d="M186 92 l2.5 6 6 2.5 -6 2.5 -2.5 6 -2.5 -6 -6 -2.5 6 -2.5z"/></g>'''
ZZZ=f'''<g class="zzz" font-family="Inter,sans-serif" font-weight="800" fill="#5d6370"><text x="150" y="44" font-size="18">z</text><text x="164" y="28" font-size="24">z</text><text x="182" y="12" font-size="30">Z</text></g>'''
BULB=f'''<g class="bulb"><circle cx="174" cy="40" r="16" fill="#ffe28a" stroke="{BEAK}" stroke-width="3"/><rect x="166" y="56" width="16" height="9" rx="2" fill="#9aa0ad"/>
<g stroke="{BEAK}" stroke-width="3" stroke-linecap="round"><line x1="174" y1="6" x2="174" y2="14"/><line x1="146" y1="20" x2="152" y2="26"/><line x1="202" y1="20" x2="196" y2="26"/></g></g>'''

STATES=[
 ("Watching","idle", dict(eye="side"), "Sits quietly and follows your cursor. Blinks every few seconds and sways gently. This is how Pip spends most of the session."),
 ("Thinking","think", dict(eye="up",extra=DOTS), "Shown while Claude decides whether to ask. Pip looks up and thought dots appear. Most of the time it goes back to watching."),
 ("Asking","ask", dict(eye="open",wing="raise",tilt=-8,extra=QMARK), "Pip tilts its head, raises a wing, and a question bubble pops in. The question card slides out next to it."),
 ("Giving a hint","hint", dict(eye="open",extra=BULB), "A lightbulb flickers on. The bulb gets brighter at hint 2 and hint 3."),
 ("Celebrating","yay", dict(eye="happy",wing="up",extra=SPARK), "A small hop, wings up, and sparkles when you answer correctly. It lasts under a second."),
 ("Snoozing","snooze", dict(eye="closed",extra=ZZZ), "Shown when you're in flow mode or Ponder is muted. Pip sleeps until you need it."),
]
