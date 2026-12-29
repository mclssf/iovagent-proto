<template>
  <div class="robot" aria-hidden="true">
    <img class="shadow" src="./images/shadow.webp" alt="" />
    <img src="./images/body.webp" alt="" />
    <img class="blink" src="./images/body_blink.webp" alt="" />
    <span class="antenna" />
    <img class="bubble" src="./images/bubble.webp" alt="" />
    <span class="dots"><i></i><i></i><i></i></span>
  </div>
</template>

<style scoped>
.robot {
  position: relative;
  width: 12.9rem;
  height: 9.4rem;
  margin: 0 auto 10px;
  transform-origin: 50% 85%;
  animation: breathe 2.2s ease-in-out infinite;
}
.robot img { position: absolute; inset: 0; width: 100%; height: 100%; }
.shadow { animation: shadow 3.6s ease-in-out infinite; }
.blink { opacity: 0; animation: robot-blink 5.2s infinite; }
.bubble { animation: float 4.2s ease-in-out infinite; }
.antenna {
  position: absolute;
  left: 82.01%;
  top: 8.8%;
  width: .45rem;
  height: .45rem;
  border-radius: 50%;
  background: #4d9bff;
  animation: pulse 2.4s ease-out infinite;
}
.dots { display: flex; position: absolute; left: 7.71%; top: 15.49%; gap: .3rem; }
.dots i { width: .25rem; height: .25rem; border-radius: 50%; background: white; animation: typing .8s infinite; }
.dots i:nth-child(2) { animation-delay: .18s; }
.dots i:nth-child(3) { animation-delay: .36s; }
@keyframes breathe {
  0%, 100% { transform: rotate(-.6deg); }
  50% { transform: translateY(-.3rem) rotate(.6deg) scale(1.015); }
}
@keyframes shadow { 50% { transform: scale(.88); opacity: .62; } }
@keyframes robot-blink { 0%, 91%, 94%, 97%, 100% { opacity: 0; } 92.2%, 95.5% { opacity: 1; } }
@keyframes float { 50% { transform: translate(-.1rem, -.15rem); } }
@keyframes pulse {
  0% { box-shadow: 0 0 0 0 #4d9bff8c; }
  70%, 100% { box-shadow: 0 0 0 .55rem #4d9bff00; }
}
@keyframes typing { 0%, 60%, 100% { transform: none; opacity: 1; } 30% { transform: translateY(-.15rem); opacity: .55; } }
@media (prefers-reduced-motion: reduce) {
  .robot, .robot * { animation: none; }
}
</style>
