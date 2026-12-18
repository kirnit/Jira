import makeRuntime from './runtime.mjs'

const reactions = new Map([
  ['Joy', 'Радость'], ['Affection', 'Ласка'], ['Sadness', 'Грусть'], ['Grumpy', 'Недовольство'],
  ['Sleepy', 'Сонливость'], ['Surprise', 'Удивление'], ['Bashful', 'Смущение'],
  ['Wave', 'Приветствие'], ['Pride', 'Гордыня'],
])

const { gsap } = window
const canvas = document.querySelector('canvas')
const list = document.querySelector('#reaction-list')
const random = document.querySelector('#random')
const play = document.querySelector('#play')
const rest = document.querySelector('#idle')
const seek = document.querySelector('#seek')
const time = document.querySelector('#time')
const playing = document.querySelector('#playing')
const buttons = new Map()
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

for (const [name, title] of reactions) {
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = title
  button.disabled = true
  button.setAttribute('aria-pressed', 'false')
  list.append(button)
  buttons.set(name, button)
}

async function loadPreview() {
  for (let attempt = 0; attempt < 8; attempt++) {
    const response = await fetch('/preview.riv')
    if (response.ok) return new Uint8Array(await response.arrayBuffer())
    if (response.status !== 503 || attempt === 7) throw new Error(await response.text())
    await new Promise(resolve => setTimeout(resolve, 300))
  }
}

try {
  const [rive, bytes] = await Promise.all([makeRuntime(), loadPreview()])
  const file = await rive.load(bytes, undefined, false)
  const artboard = file.defaultArtboard()
  const renderer = rive.makeRenderer(canvas)
  // The Rive CLI's local player build strips timeline names. It keeps
  // scene.rml's order, with the idle timeline first.
  const order = ['Idle', ...reactions.keys()]
  if (artboard.animationCount() !== order.length) throw new Error('В Rive отсутствуют анимации')
  const clips = new Map(order.map((name, index) => {
    const animation = artboard.animationByIndex(index)
    return [name, {
      instance: new rive.LinearAnimationInstance(animation, artboard),
      seconds: animation.duration / animation.fps,
    }]
  }))
  const idle = clips.get('Idle')
  let timeline
  let current
  let previous
  let pending
  let seconds = 0

  function draw() {
    artboard.advance(0)
    renderer.clear()
    renderer.save()
    const margin = Math.ceil(canvas.width * .035)
    renderer.align(rive.Fit.contain, rive.Alignment.center, {
      minX: margin, minY: margin, maxX: canvas.width - margin, maxY: canvas.height - margin,
    }, artboard.bounds)
    artboard.draw(renderer)
    renderer.restore()
    rive.resolveAnimationFrame()
  }

  function apply(clip, position, mix = 1) {
    clip.instance.time = position
    clip.instance.advance(0)
    clip.instance.apply(mix)
  }

  function seekTo(position, idlePhase = 0) {
    seconds = position
    const clip = clips.get(current)
    const blend = Math.min(1, position / .12)
    apply(idle, 0)
    if (blend < 1 && idlePhase) apply(idle, idlePhase, 1 - blend)
    apply(clip, seconds, blend)
    draw()
    seek.value = seconds
    time.textContent = seconds.toFixed(2) + ' с'
  }

  function updateButtons(name) {
    for (const [key, button] of buttons) button.setAttribute('aria-pressed', String(key === name))
    random.dataset.reaction = name ?? ''
  }

  function goIdle() {
    timeline?.kill()
    if (current) apply(clips.get(current), 0)
    current = undefined
    updateButtons()
    apply(idle, 0)
    draw()
    seconds = 0
    seek.value = 0
    seek.disabled = true
    time.textContent = '0.00 с'
    playing.textContent = 'Покой'
    play.textContent = 'Случайная реакция'
    if (reducedMotion.matches) return
    const clock = { position: 0 }
    timeline = gsap.timeline({ repeat: -1 }).to(clock, {
      position: idle.seconds,
      duration: idle.seconds,
      ease: 'none',
      onUpdate: () => { apply(idle, clock.position); draw() },
    })
  }

  function playSelection(name) {
    const phase = current ? 0 : idle.instance.time
    timeline?.kill()
    if (current) apply(clips.get(current), 0)
    current = name
    previous = name
    seconds = 0
    updateButtons(name)
    const clip = clips.get(name)
    const end = clip.seconds
    seek.max = end
    seek.disabled = false
    playing.textContent = reactions.get(name)
    play.textContent = 'Пауза'
    const clock = { position: 0 }
    seekTo(0, phase)
    timeline = gsap.timeline({
      paused: true,
      onComplete: () => {
        const queued = pending
        pending = undefined
        if (queued) playSelection(queued)
        else goIdle()
      },
    }).to(clock, {
      position: end, duration: end, ease: 'none',
      onUpdate: () => seekTo(clock.position, phase),
    })
    timeline.play()
  }

  function chooseRandom() {
    const choices = [...reactions.keys()].filter(name => name !== previous)
    const choice = choices[Math.floor(Math.random() * choices.length)]
    if (current && !timeline.paused()) {
      pending = choice
    } else {
      playSelection(choice)
    }
  }

  for (const [name, button] of buttons) {
    button.disabled = false
    button.addEventListener('click', () => { pending = undefined; playSelection(name) })
  }
  for (const button of [random, play, rest]) button.disabled = false
  random.addEventListener('click', chooseRandom)
  play.addEventListener('click', () => {
    if (!current) return chooseRandom()
    if (timeline.paused()) { timeline.resume(); play.textContent = 'Пауза' }
    else { timeline.pause(); play.textContent = 'Продолжить' }
  })
  rest.addEventListener('click', () => { pending = undefined; goIdle() })
  seek.addEventListener('input', () => {
    timeline.pause().time(Number(seek.value), true)
    seekTo(Number(seek.value))
    play.textContent = 'Продолжить'
  })
  reducedMotion.addEventListener('change', () => { if (!current) goIdle() })
  let autoPaused
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && timeline && !timeline.paused()) {
      autoPaused = timeline
      timeline.pause()
    } else if (!document.hidden && autoPaused && autoPaused === timeline) {
      autoPaused.resume()
      autoPaused = undefined
    }
  })
  const resize = new ResizeObserver(() => {
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2)
    const width = Math.round(canvas.clientWidth * pixelRatio)
    const height = Math.round(width * 570 / 520)
    if (width && (canvas.width !== width || canvas.height !== height)) {
      canvas.width = width
      canvas.height = height
      draw()
    }
  })
  resize.observe(canvas)
  window.addEventListener('pagehide', event => {
    if (event.persisted) return
    timeline?.kill()
    resize.disconnect()
    for (const animation of clips.values()) animation.instance.delete()
    artboard.delete()
    file.delete()
    renderer.delete()
  })
  goIdle()
  document.documentElement.dataset.ready = 'true'
} catch (error) {
  console.error(error)
  playing.textContent = 'Ошибка загрузки Rive. Обновите страницу.'
}
