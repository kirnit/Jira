const { gsap } = window
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
const toggle = document.querySelector('.main-menu-toggle')
const drawer = document.querySelector('#site-drawer')
const drawerLinks = [...drawer.querySelectorAll('a')]
const [topBar, middleBar, bottomBar] = toggle.children
const detailsSelector = '.project-folders, .sprint-actions'
let drawerOpen = false

function hideDrawer() {
  drawer.hidden = true
  toggle.classList.remove('drawer-visible')
}

const drawerTimeline = gsap.timeline({
  paused: true, defaults: { ease: 'power3.out' }, onReverseComplete: hideDrawer,
})
  .addLabel('open', 0)
  .fromTo(drawer, { xPercent: 100 }, { xPercent: 0, duration: .34 }, 'open')
  .to(topBar, { y: 5, rotation: 45, duration: .22 }, 'open')
  .to(middleBar, { opacity: 0, duration: .12 }, 'open')
  .to(bottomBar, { y: -5, rotation: -45, duration: .22 }, 'open')
  .fromTo(drawer.querySelector('h2'), { opacity: 0 }, { opacity: 1, duration: .14 }, 'open+=0.12')
  .fromTo(drawerLinks, { opacity: 0, x: 10 }, { opacity: 1, x: 0, duration: .15, stagger: .026 }, 'open+=0.08')

function runDrawerMotion() {
  if (reducedMotion.matches) {
    drawerTimeline.progress(drawerOpen ? 1 : 0).pause()
    if (!drawerOpen) hideDrawer()
  } else if (drawerOpen) drawerTimeline.timeScale(1).play()
  else if (drawerTimeline.progress() > 0) drawerTimeline.timeScale(1.2).reverse()
  else hideDrawer()
}

function closeDisclosures(except = null) {
  for (const details of document.querySelectorAll(detailsSelector)) {
    if (details.open && !details.contains(except)) details.open = false
  }
}

function openDrawer() {
  closeDisclosures()
  drawerOpen = true
  drawer.hidden = false
  drawer.inert = false
  toggle.classList.add('drawer-visible')
  toggle.setAttribute('aria-expanded', 'true')
  toggle.setAttribute('aria-label', 'Закрыть меню')
  runDrawerMotion()
  const firstLink = drawer.querySelector('[aria-current]') ?? drawerLinks[0]
  firstLink.focus({ preventScroll: true })
}

export function closeDrawer(restoreFocus = false) {
  if (!drawerOpen) return
  drawerOpen = false
  if (restoreFocus || drawer.contains(document.activeElement)) toggle.focus({ preventScroll: true })
  drawer.inert = true
  toggle.setAttribute('aria-expanded', 'false')
  toggle.setAttribute('aria-label', 'Меню')
  runDrawerMotion()
}

export function setDrawerRoute(view) {
  for (const link of drawerLinks) {
    const route = link.hash.slice(2) || 'home'
    const current = view === route || (route === 'home' && ['category', 'project'].includes(view))
    if (current) link.setAttribute('aria-current', view === route ? 'page' : 'location')
    else link.removeAttribute('aria-current')
  }
}

toggle.addEventListener('click', () => drawerOpen ? closeDrawer(true) : openDrawer())

document.addEventListener('click', event => {
  const target = event.target
  if (!drawer.contains(target) && !toggle.contains(target)) closeDrawer()
  else if (target.closest('.drawer-links a') && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) closeDrawer(true)
  closeDisclosures(target)
}, { capture: true })

document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return
  if (CSS.supports('selector(:open)') && document.querySelector('#actor:open')) return
  const details = [...document.querySelectorAll(detailsSelector)].find(item => item.open)
  if (details) {
    event.preventDefault()
    details.open = false
    details.querySelector('summary').focus()
  } else if (drawerOpen) {
    event.preventDefault()
    closeDrawer(true)
  }
})

export function setupDialog(dialog) {
  let initialValues = ''
  let outsidePointer = false
  let closing = false
  let opener = null

  function finishClose() {
    closing = false
    dialog.close()
    dialog.classList.remove('dialog-closing')
    if (opener?.isConnected && !opener.closest('[inert]')) opener.focus({ preventScroll: true })
    opener = null
  }

  const motion = gsap.timeline({ paused: true, onReverseComplete: finishClose })
    .fromTo(dialog, { opacity: 0, scale: .98, y: 6 }, { opacity: 1, scale: 1, y: 0, duration: .21, ease: 'power2.out' })

  const values = () => JSON.stringify([...dialog.querySelectorAll('form')].map(form => [...new FormData(form)]))
  const dirty = () => dialog.open && !closing && values() !== initialValues
  const canLeave = () => !dirty() || window.confirm('Есть несохранённые изменения. Закрыть без сохранения?')
  const remember = () => { initialValues = values() }

  function show() {
    if (!dialog.open) {
      const focused = document.activeElement
      opener = focused.closest(detailsSelector)?.querySelector('summary') ?? focused
    }
    closeDrawer()
    closeDisclosures()
    remember()
    if (!dialog.open) dialog.showModal()
    else dialog.querySelector('.close-button').focus()
    closing = false
    dialog.classList.remove('dialog-closing')
    if (reducedMotion.matches) motion.progress(1).pause()
    else motion.timeScale(1).play()
  }

  function close({ discard = false } = {}) {
    if (!dialog.open || closing) return true
    if (!discard && !canLeave()) return false
    closing = true
    dialog.classList.add('dialog-closing')
    if (!reducedMotion.matches && motion.progress() > 0) motion.timeScale(1.4).reverse()
    else {
      motion.progress(0, true).pause()
      finishClose()
    }
    return true
  }

  function outside(event) {
    if (event.target !== dialog) return false
    const box = dialog.getBoundingClientRect()
    return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom
  }

  dialog.addEventListener('pointerdown', event => { outsidePointer = outside(event) })
  dialog.addEventListener('click', event => {
    if (outsidePointer && outside(event)) close()
    outsidePointer = false
  })
  dialog.addEventListener('cancel', event => {
    event.preventDefault()
    close()
  })
  reducedMotion.addEventListener('change', () => {
    if (!reducedMotion.matches || !dialog.open) return
    if (closing) {
      motion.progress(0, true).pause()
      finishClose()
    } else motion.progress(1).pause()
  })
  window.addEventListener('beforeunload', event => {
    if (!dirty()) return
    event.preventDefault()
    event.returnValue = true
  })
  return { canLeave, close, dirty, remember, show }
}

reducedMotion.addEventListener('change', runDrawerMotion)

export function setupTabIndicator(nav) {
  const indicator = document.createElement('span')
  indicator.className = 'tab-indicator'
  indicator.setAttribute('aria-hidden', 'true')
  nav.append(indicator)

  let frame
  function update(animate = false) {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      const current = nav.querySelector('[aria-current]')
      if (!current) return
      const x = current.offsetLeft
      const width = current.offsetWidth
      indicator.classList.toggle('moves', animate)
      indicator.style.transform = `translateX(${x}px) scaleX(${width})`
    })
  }
  new ResizeObserver(() => update()).observe(nav)
  return update
}
