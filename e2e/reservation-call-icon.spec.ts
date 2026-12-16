import { test, expect } from '@playwright/test'
import { signInAsDemoUser } from './helpers/session'

/**
 * HOS-8: the call icon in the reservations list used leftover pink (#f093fb)
 * instead of brand purple (#7133D9). Expand a demo booking that has a phone
 * number and assert the circular call button matches the dashboard accent.
 */

test.describe('reservation call icon color', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('uses brand purple for the call button next to WhatsApp', async ({ page, context, baseURL }) => {
    await signInAsDemoUser(context, baseURL!)
    await page.clock.setFixedTime(new Date('2026-09-12T10:00:00Z'))

    await page.route('**/api/dashboard/arrival-message-skip**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ status: null }),
      })
    })

    await page.goto('/dashboard?room=DEMO_ROOM_002')

    const guestHeading = page.getByRole('heading', { name: 'מור אלמוג' })
    await expect(guestHeading).toBeVisible()
    await guestHeading.scrollIntoViewIfNeeded()
    await guestHeading.click()

    const callButton = page.getByTestId('reservation-call-button').first()
    await expect(callButton).toBeVisible()
    await expect(callButton).toHaveCSS('background-color', 'rgb(113, 51, 217)')

    const whatsappButton = page.getByRole('link', { name: /וואטסאפ/ }).first()
    await expect(whatsappButton).toBeVisible()
    await expect(whatsappButton).toHaveCSS('background-color', 'rgb(37, 211, 102)')

    await page.screenshot({ path: '/opt/cursor/artifacts/reservation_call_whatsapp_buttons.png' })
  })

  test('shows channel message button and add-phone prompt when booking has no phone', async ({ page, context, baseURL }) => {
    await signInAsDemoUser(context, baseURL!)
    await page.clock.setFixedTime(new Date('2026-05-02T10:00:00Z'))

    await page.route('**/api/dashboard/arrival-message-skip**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ status: null }),
      })
    })

    await page.goto('/dashboard?room=DEMO_ROOM_002')

    // Find and expand Rachel Manor (Airbnb booking without phone)
    const rachelHeading = page.getByRole('heading', { name: 'רחל מנור' })
    await expect(rachelHeading).toBeVisible()
    await rachelHeading.scrollIntoViewIfNeeded()
    await rachelHeading.click()

    // Channel message button should be visible with link to Airbnb
    const channelMessageBtn = page.getByTestId('reservation-channel-message-button').first()
    await expect(channelMessageBtn).toBeVisible()
    await expect(channelMessageBtn).toContainText('שלח הודעה / פתח באיירבנב')
    await expect(channelMessageBtn).toHaveAttribute('href', /airbnb\.com/)

    // Phone row should show missing status and "+ הוסף טלפון" button
    await expect(page.getByText(/לא סופק ע״י Airbnb/).first()).toBeVisible()
    await expect(page.getByTestId('reservation-add-phone-button').first()).toBeVisible()

    await channelMessageBtn.scrollIntoViewIfNeeded()
    await page.evaluate(() => window.scrollBy(0, 320))
    await page.waitForTimeout(200)
    await page.screenshot({ path: '/opt/cursor/artifacts/reservation_details_channel_no_phone.png' })
  })

  test('allows adding phone to channel booking and reveals call/WhatsApp buttons', async ({ page, context, baseURL }) => {
    await signInAsDemoUser(context, baseURL!)
    await page.clock.setFixedTime(new Date('2026-05-02T10:00:00Z'))

    await page.route('**/api/dashboard/arrival-message-skip**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ status: null }),
      })
    })

    await page.goto('/dashboard?room=DEMO_ROOM_002')

    // Find and expand Rachel Manor
    const rachelHeading = page.getByRole('heading', { name: 'רחל מנור' })
    await expect(rachelHeading).toBeVisible()
    await rachelHeading.scrollIntoViewIfNeeded()
    await rachelHeading.click()

    // Click "+ הוסף טלפון"
    await page.getByTestId('reservation-add-phone-button').first().click()

    // Form should appear with enabled phone input
    const phoneInput = page.getByPlaceholder('052-1234567')
    await expect(phoneInput).toBeVisible()
    await expect(phoneInput).toBeEnabled()
    await phoneInput.scrollIntoViewIfNeeded()

    await page.screenshot({ path: '/opt/cursor/artifacts/reservation_edit_channel_phone.png' })

    // Enter phone and submit
    await phoneInput.fill('050-1234567')
    await page.getByRole('button', { name: /עדכן פרטים/ }).click()

    // Form should close
    await expect(phoneInput).not.toBeVisible()

    // Now call and WhatsApp buttons should be visible in the expanded card!
    const callBtn = page.getByTestId('reservation-call-button').first()
    await expect(callBtn).toBeVisible()
    await callBtn.scrollIntoViewIfNeeded()
    const waBtn = page.getByRole('link', { name: /וואטסאפ/ }).first()
    await expect(waBtn).toBeVisible()

    await page.screenshot({ path: '/opt/cursor/artifacts/reservation_details_after_phone_added.png' })
  })
})
