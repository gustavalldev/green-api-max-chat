import { expect, test, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'

test('вход, номер, очередь, обрыв связи и выход через локальный сервер', async ({ page }) => {
  let polls = 0
  let lookups = 0
  let sends = 0
  page.on('request', request => {
    if (request.url().endsWith('/receiveNotification')) polls++
    if (request.url().endsWith('/checkAccount')) lookups++
    if (request.url().endsWith('/sendMessage')) sends++
  })
  await page.goto('/')
  const login = page.getByText('Подключиться', { exact: true })
  const id = page.getByLabel('idInstance')
  const token = page.getByLabel('apiTokenInstance')
  await id.fill('abc')
  await login.click()
  await expect(page.getByRole('alert')).toContainText('10 цифр')
  await id.fill('0000000000')
  await token.fill(randomUUID())
  await login.click()
  await expect(page.getByRole('alert')).toContainText('Нет доступа')
  await id.fill('3100000000')
  await login.click()
  const create = page.getByRole('button', { name: 'Новый чат' }).first()
  await create.click()
  const phone = page.getByLabel('Номер получателя')
  await phone.fill('test')
  await phone.press('Enter')
  await expect(page.getByRole('alert')).toContainText('Введите номер')
  expect(lookups).toBe(0)
  await phone.fill('375000000000')
  await phone.press('Enter')
  await expect(page.getByRole('alert')).toContainText('не найден')
  await phone.fill('70000000466')
  await phone.press('Enter')
  await expect(page.getByRole('alert')).toContainText(/HTTP 466.*лимит проверок номеров/)
  await phone.fill('+7 (000) 000-00-00')
  await phone.press('Enter')
  const box = page.getByRole('textbox', { name: 'Сообщение' })
  const log = page.getByRole('log')
  await expect(page.getByRole('heading', { name: '+7 000 000-00-00' })).toBeVisible()
  await box.fill('   ')
  await box.press('Enter')
  await expect(page.getByLabel('Отправить')).toBeDisabled()
  await box.fill('x'.repeat(4001))
  await expect(page.getByLabel('Отправить')).toBeDisabled()
  expect(sends).toBe(0)
  await box.fill('  Первая')
  await box.press('Shift+Enter')
  await box.pressSequentially('123  ')
  await box.press('Enter')
  await expect(log.getByLabel('Прочитано')).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('Переподключаемся')
  await expect(page.getByText('Второй чат')).toBeVisible()
  expect(await log.locator('.message-text').allTextContents()).toEqual([
    '  Первая\n123  ', 'Ответ на «  Первая\n123  »',
  ])
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Собеседник' })).toBeVisible()
  await box.fill('Черновик')
  await page.getByText('Второй чат').click()
  await expect(box).toBeEmpty()
  await create.click()
  await phone.fill('80000000000')
  await phone.press('Enter')
  await expect(box).toHaveValue('Черновик')
  expect(lookups).toBe(3)
  await box.fill('Сбой')
  await page.getByLabel('Отправить').click()
  await expect(log.getByRole('alert')).toContainText(/Доставка неизвестна.*дубль/)
  await log.getByText('Вернуть в поле ввода').click()
  await expect(box).toHaveValue('Сбой')
  expect(sends).toBe(2)
  await box.fill('Лимит чатов')
  await box.press('Enter')
  await expect(log.getByRole('alert').last()).toContainText(/HTTP 466.*лимит чатов/)
  await expect(log.getByRole('alert').last()).not.toContainText('Доставка неизвестна')
  expect(sends).toBe(3)
  await page.getByLabel('Выйти').click()
  await expect(token).toHaveValue('')
  const count = polls
  await page.waitForTimeout(800)
  expect(polls).toBe(count)
  expect(count).toBeGreaterThan(5)
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0])
})

test('на узком экране демочат отвечает локально и сохраняет черновики', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const requests: string[] = []
  page.on('request', req => {
    if (req.url().includes('/api/') || !req.url().startsWith('http://127.0.0.1:5197/')) requests.push(req.method())
  })
  await page.goto('/')
  await page.getByText('Открыть демочат').click()
  const box = page.getByRole('textbox', { name: 'Сообщение' })
  await box.fill('Привет')
  await page.getByLabel('Отправить').click()
  await expect(page.getByRole('log').getByText(/Демоответ/)).toBeVisible()
  await box.fill('Черновик')
  await page.getByLabel('Назад к чатам').click()
  await page.getByLabel('Поиск чатов').fill('Лера')
  await page.getByText('Лера Соколова').click()
  await expect(box).toHaveValue('Черновик')
  await box.fill('я'.repeat(4000))
  await box.press('Enter')
  await expect(box).toBeEmpty()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  await page.getByLabel('Назад к чатам').click()
  await page.getByLabel('Новый чат').click()
  await page.getByLabel('Номер получателя').fill('+375 00 000 00 00')
  await page.getByText('Создать чат').click()
  await expect(page.getByRole('heading', { name: '+375 00 000-00-00' })).toBeVisible()
  expect(requests).toEqual([])
})

for (const width of [320, 390]) {
  test('список после длинного сообщения и ответа при ширине ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 })
    await page.goto('/?demo')
    const box = page.getByRole('textbox', { name: 'Сообщение' })
    const log = page.getByRole('log')
    const back = page.getByLabel('Назад к чатам')
    const create = page.getByRole('button', { name: 'Новый чат' })
    const exit = page.getByRole('button', { name: 'Выйти' })
    const contact = page.getByRole('button', { name: /Лера Соколова/ })
    for (const text of ['Добрый день! Скажите, пожалуйста, вы получили мои документы?', 'я'.repeat(4000)]) {
      await box.fill(text)
      await page.getByLabel('Отправить').click()
      await expect(log.locator('.message-text').last()).toContainText('Демоответ на сообщение «' + text.slice(0, 100))
      await back.click()
      await expect(contact).toContainText('Демоответ')
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      await expect(page.locator('aside')).toBeInViewport({ ratio: 1 })
      for (const button of [create, exit]) {
        await expect(button).toBeInViewport({ ratio: 1 })
        await expect(button).toBeEnabled()
      }
      await expect(page.getByText('2', { exact: true })).toBeInViewport({ ratio: 1 })
      await expect(contact.getByText(/^\d\d:\d\d$/)).toBeInViewport({ ratio: 1 })
      if (text.length < 4000) await contact.click()
    }
    await create.click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByLabel('Закрыть').click()
    await exit.click()
    await expect(page.getByText('Войти в MAX')).toBeVisible()
  })
}

test('отправка без randomUUID и сохранение черновика при локальном сбое', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', issue => errors.push(issue.name))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => Object.defineProperty(crypto, 'randomUUID', { value: undefined }))
  await page.goto('/?demo')
  const box = page.getByRole('textbox', { name: 'Сообщение' })
  const log = page.getByRole('log')
  const text = '  Текст с отступами  '
  await box.fill(text)
  // Fail exactly once before dispatch, independently of any network error.
  await page.evaluate(() => {
    const Original = window.AbortController
    window.AbortController = class extends Original {
      constructor() {
        super()
        window.AbortController = Original
        throw new Error('test local failure')
      }
    }
  })
  await box.press('Enter')
  await expect(page.getByRole('alert')).toContainText('Текст сохранён')
  await expect(box).toHaveValue(text)
  await expect(log.getByText(text)).toHaveCount(0)
  await page.getByLabel('Назад к чатам').click()
  await page.getByText('Лера Соколова').click()
  await expect(box).toHaveValue(text)
  await box.press('Enter')
  await expect(box).toBeEmpty()
  await expect(log.getByText(/Демоответ/)).toBeVisible()
  expect((await log.locator('.message-text').allTextContents()).slice(-2)).toEqual([
    text, 'Демоответ на сообщение «' + text + '»',
  ])
  expect(errors).toEqual([])
})

async function openMockChat(page: Page) {
  await page.goto('/')
  await page.getByLabel('idInstance').fill('3100000000')
  await page.getByLabel('apiTokenInstance').fill(randomUUID())
  await page.getByText('Подключиться', { exact: true }).click()
  await page.getByRole('button', { name: 'Новый чат' }).first().click()
  await page.getByLabel('Номер получателя').fill('70000000000')
  await page.getByText('Создать чат').click()
  return page.getByRole('textbox', { name: 'Сообщение' })
}

test('потерянный ответ SendMessage не приводит к автоматической повторной отправке', async ({ page }) => {
  let sends = 0
  page.on('request', request => {
    if (request.url().endsWith('/sendMessage')) sends++
  })
  const box = await openMockChat(page)
  const log = page.getByRole('log')
  await box.fill('Потерянный ответ')
  await box.press('Enter')
  await expect(log.getByLabel('Доставка неизвестна')).toBeVisible()
  await expect(log.getByRole('alert')).toContainText(/Доставка неизвестна.*дубль/)
  await expect(log.locator('.message-text')).toHaveCount(1)
  await log.getByText('Вернуть в поле ввода').click()
  await expect(box).toHaveValue('Потерянный ответ')
  await page.waitForTimeout(1250)
  expect(sends).toBe(1)
})

test('при опережении на две секунды ответ идёт после вопроса, старое событие не портит превью', async ({ page }) => {
  await page.addInitScript(() => {
    const now = Date.now
    Date.now = () => now() + 2000
  })
  const box = await openMockChat(page)
  await box.fill('Вопрос')
  await box.press('Enter')
  const texts = page.getByRole('log').locator('.message-text')
  await expect(texts).toHaveText(['Запоздалое событие', 'Вопрос', 'Ответ на «Вопрос»'])
  await expect(page.locator('aside .chat-row').first()).toContainText('Ответ на «Вопрос»')
})

for (const mobile of [false, true]) {
  test.describe(mobile ? 'Сенсорный экран' : 'Компьютер', () => {
    test.use(mobile
      ? { hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } }
      : { viewport: { width: 1280, height: 768 } })

    test('длинный черновик открывается в конце и дополняется без потери текста', async ({ page }) => {
      await page.goto('/?demo')
      const box = page.getByRole('textbox', { name: 'Сообщение' })
      const text = 'Строка длинного черновика\n'.repeat(65) + 'Последняя строка'
      await box.fill(text)
      if (mobile) await page.getByLabel('Назад к чатам').click()
      else await page.getByRole('button', { name: /Миша Ветров/ }).click()
      await page.getByRole('button', { name: /Лера Соколова/ }).click()
      await expect(box).toHaveValue(text)
      if (mobile) await expect(box).not.toBeFocused()
      else await expect(box).toBeFocused()
      const caret = await box.evaluate((field: HTMLTextAreaElement) => ({
        start: field.selectionStart, end: field.selectionEnd,
        bottom: field.scrollHeight - field.scrollTop - field.clientHeight,
      }))
      expect(caret.start).toBe(text.length)
      expect(caret.end).toBe(text.length)
      expect(caret.bottom).toBeLessThanOrEqual(1)
      if (mobile) await box.focus()
      await page.keyboard.insertText(' готова')
      await expect(box).toHaveValue(text + ' готова')
    })
  })
}
