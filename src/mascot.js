import makeRuntime from '/vendor/rive-canvas.mjs'

// The local Rive build strips timeline names. Order matches scene.rml.
const reactions = [
  'Кот радуется', 'Кот ласково наклоняет голову', 'Кот грустит', 'Кот хмурится',
  'Кот зевает', 'Кот удивляется', 'Кот смущается', 'Кот машет лапкой',
  'Кот поправляет академическую шапочку',
]

const button = document.querySelector('.club-mascot')
const canvas = button.querySelector('canvas')
const status = document.querySelector('.mascot-status')
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
const { gsap } = window

let activate
let queued = false
button.addEventListener('click', () => {
  if (activate) activate()
  else queued = true
})

async function initialize() {
  const [rive, response] = await Promise.all([
    makeRuntime(), fetch('/assets/club-cat.riv'),
  ])
  if (!response.ok) throw new Error('Rive HTTP ' + response.status)
  const file = await rive.load(new Uint8Array(await response.arrayBuffer()), undefined, false)
  const artboard = file.defaultArtboard()
  if (artboard.animationCount() !== reactions.length + 1) throw new Error('Unexpected mascot timeline count')

  const renderer = rive.makeRenderer(canvas)
  const clips = Array.from({ length: artboard.animationCount() }, (_, index) => {
    const animation = artboard.animationByIndex(index)
    return {
      instance: new rive.LinearAnimationInstance(animation, artboard),
      seconds: animation.duration / animation.fps,
    }
  })
  const idle = clips[0]

  let timeline
  let active
  let previous = -1
  let inViewport = true

  function apply(clip, seconds, mix = 1) {
    clip.instance.time = seconds
    clip.instance.advance(0)
    clip.instance.apply(mix)
  }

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

  function updatePlayback() {
    timeline?.paused(document.hidden || !inViewport)
  }

  function rest() {
    timeline?.kill()
    timeline = undefined
    if (active) apply(active, 0)
    active = undefined
    delete button.dataset.reaction
    apply(idle, 0)
    draw()
    if (reducedMotion.matches) return
    const clock = { seconds: 0 }
    timeline = gsap.timeline({ paused: true, repeat: -1 }).to(clock, {
      seconds: idle.seconds,
      duration: idle.seconds,
      ease: 'none',
      onUpdate: () => { apply(idle, clock.seconds); draw() },
    })
    updatePlayback()
  }

  function react() {
    if (active || !inViewport || document.hidden) {
      queued = true
      return
    }

    queued = false
    const options = previous < 0 ? reactions.length : reactions.length - 1
    let choice = Math.floor(Math.random() * options)
    if (previous >= 0 && choice >= previous) choice++
    previous = choice

    const clip = clips[choice + 1]
    const idlePhase = idle.instance.time
    timeline?.kill()
    active = clip
    button.dataset.reaction = String(choice + 1)
    status.textContent = reactions[choice]
    const clock = { seconds: 0 }
    timeline = gsap.timeline({
      paused: true,
      onComplete: () => {
        rest()
        if (queued) react()
      },
    })
    if (reducedMotion.matches) {
      apply(idle, 0)
      apply(clip, clip.seconds * .43)
      draw()
      timeline.to(clock, { seconds: 1, duration: .86 })
    } else {
      timeline.to(clock, {
        seconds: clip.seconds,
        duration: clip.seconds,
        ease: 'none',
        onUpdate: () => {
          const mix = Math.min(1, clock.seconds / .12)
          apply(idle, 0)
          if (mix < 1) apply(idle, idlePhase, 1 - mix)
          apply(clip, clock.seconds, mix)
          draw()
        },
      })
    }
    updatePlayback()
  }

  function syncVisibility() {
    if (queued && !active && inViewport && !document.hidden) react()
    else updatePlayback()
  }

  function syncMotionPreference() {
    queued = false
    rest()
  }

  const sizeObserver = new ResizeObserver(() => {
    const size = Math.round(button.clientWidth * Math.min(devicePixelRatio || 1, 2))
    if (size && size !== canvas.width) {
      canvas.width = canvas.height = size
      draw()
    }
  })
  const visibilityObserver = new IntersectionObserver(([entry]) => {
    inViewport = entry.isIntersecting
    syncVisibility()
  })
  sizeObserver.observe(button)
  visibilityObserver.observe(button)
  document.addEventListener('visibilitychange', syncVisibility)
  reducedMotion.addEventListener('change', syncMotionPreference)
  window.addEventListener('pagehide', event => {
    if (event.persisted) return
    timeline?.kill()
    sizeObserver.disconnect()
    visibilityObserver.disconnect()
    document.removeEventListener('visibilitychange', syncVisibility)
    reducedMotion.removeEventListener('change', syncMotionPreference)
    for (const clip of clips) clip.instance.delete()
    artboard.delete()
    file.delete()
    renderer.delete()
  })

  activate = react
  rest()
  requestAnimationFrame(() => { button.dataset.ready = 'true' })
  if (queued) react()
}

initialize().catch(() => {
  button.disabled = true
  status.textContent = 'Не удалось загрузить анимацию кота'
})
