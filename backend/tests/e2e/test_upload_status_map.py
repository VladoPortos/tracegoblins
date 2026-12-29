import re
from pathlib import Path

import pytest
from playwright.sync_api import Page, expect

pytestmark = pytest.mark.e2e

ROOT = Path(__file__).resolve().parents[3]
SAMPLE = ROOT / "backend/tests/fixtures/logs/sample_log-1780472760441.txt"


def _bootstrap_admin(page: Page) -> None:
    # The E2E suite shares ONE live DB. If /setup is still open we create the first
    # admin here; if a prior test already completed setup, the SPA client-side
    # redirects /setup -> /login, so we sign in with the same credentials instead.
    # Either path lands on the "Job logs" dashboard logged in as the admin.
    # We branch on the unique heading rather than page.url, because the React
    # <Navigate> redirect resolves asynchronously (after the setup-status query),
    # so page.url can still read /setup at the moment of the check.
    page.goto("/setup")
    setup_heading = page.get_by_role("heading", name="Create the first administrator")
    login_heading = page.get_by_role("heading", name="Sign in to your workspace")
    expect(setup_heading.or_(login_heading)).to_be_visible()
    if login_heading.is_visible():
        page.get_by_label("Email").fill("admin@example.com")
        page.get_by_label("Password", exact=True).fill("sup3r-s3cret-admin")
        page.get_by_role("button", name="Sign in").click()
    else:
        page.get_by_label("Email").fill("admin@example.com")
        page.get_by_label("Display name").fill("Boss Admin")
        page.get_by_label("Password", exact=True).fill("sup3r-s3cret-admin")
        page.get_by_label("Confirm password").fill("sup3r-s3cret-admin")
        page.get_by_role("button", name="Create admin").click()
    expect(page.get_by_role("heading", name="Job logs")).to_be_visible()


def test_upload_parse_statusmap_drawer_delete(page: Page):
    _bootstrap_admin(page)

    # Upload the sample log via the modal (file tab), with a deterministic template name
    # so the resulting card has a stable accessible name to click later.
    page.get_by_role("button", name="Upload log").first.click()  # header button (the empty-state one is also named "Upload log")
    page.get_by_role("button", name="Upload file").click()
    page.get_by_label("Log file").set_input_files(str(SAMPLE))
    page.get_by_label("Template name (optional)").fill("Win deploy")
    page.get_by_role("button", name="Upload & analyze").click()

    # Lands on the Status Map (/runs/:id); the run has one unreachable host (100.70.7.24).
    expect(page).to_have_url(re.compile(r"/runs/[0-9a-f-]+"))
    expect(page.get_by_text("Status map")).to_be_visible()
    expect(page.get_by_role("button", name="First failure")).to_be_visible()

    # First failure -> drawer opens on the unreachable 'Gathering Facts' with the failure detail.
    page.get_by_role("button", name="First failure").click()
    expect(page.get_by_text("Failure detail")).to_be_visible()
    expect(page.get_by_text("100.70.7.24").first).to_be_visible()

    # Back to My logs; the run card (named by its template) is present.
    page.get_by_role("button", name="Back").click()
    expect(page.get_by_role("heading", name="Job logs")).to_be_visible()
    card = page.get_by_role("button", name=re.compile("Win deploy"))
    expect(card).to_be_visible()

    # Re-open the run and delete it (the confirm() dialog is auto-accepted), then assert it's gone.
    card.click()
    expect(page).to_have_url(re.compile(r"/runs/[0-9a-f-]+"))
    page.once("dialog", lambda d: d.accept())
    page.get_by_role("button", name="Delete").click()
    expect(page.get_by_role("heading", name="Job logs")).to_be_visible()
    expect(page.get_by_text("No logs yet")).to_be_visible()


def test_first_failure_prefers_an_unhandled_error(page: Page):
    _bootstrap_admin(page)
    page.get_by_role("button", name="Upload log").first.click()
    page.get_by_placeholder("Paste the AWX/Ansible stdout log…").fill(
        'PLAY [deploy] ***\nTASK [Optional probe] ***\n'
        'fatal: [web]: FAILED! => {"msg":"optional component missing"}\n...ignoring\n'
        'TASK [Start service] ***\nfatal: [web]: FAILED! => {"msg":"port taken"}\n'
        'PLAY RECAP ***\nweb : ok=1 changed=0 unreachable=0 failed=1 skipped=0 rescued=0 ignored=1\n'
    )
    page.get_by_label("Template name (optional)").fill("Handled error")
    page.get_by_role("button", name="Upload & analyze").click()
    page.get_by_role("button", name="First failure").click()
    expect(page.get_by_text("port taken")).to_be_visible()
    page.get_by_role("button", name="Back", exact=True).click()
    page.get_by_role("link", name="Open first failure for Handled error").click()
    expect(page.get_by_text("port taken")).to_be_visible()
    page.get_by_role("button", name="Optional probe", exact=True).click()
    expect(page.get_by_text("Ignored", exact=True).first).to_be_visible()
    expect(page.get_by_text("optional component missing")).to_be_visible()
    page.once("dialog", lambda d: d.accept())
    page.get_by_role("button", name="Delete", exact=True).click()
    expect(page.get_by_role("heading", name="Job logs")).to_be_visible()


def test_triage_without_recap_and_recover_from_request_errors(page: Page):
    _bootstrap_admin(page)
    page.get_by_role("button", name="Upload log").first.click()
    page.get_by_placeholder("Paste the AWX/Ansible stdout log…").fill(
        'PLAY [deploy] ***\nTASK [Probe] ***\nok: [web]\n'
        'fatal: [db]: FAILED! => {"msg":"non-zero return code","stderr":"disk full","rc":1}\n'
        'TASK [Restart] ***\nskipping: [web]\nok: [db]\n'
        'TASK [Verify] ***\nfatal: [web]: UNREACHABLE! => {"msg":["no route","check DNS"]}\n'
        'TASK [Optional A] ***\nskipping: [web]\nTASK [Optional B] ***\nskipping: [web]\n'
        'TASK [Optional C] ***\nskipping: [web]\n'
    )
    page.get_by_label("Template name (optional)").fill("Triage demo")
    page.get_by_role("button", name="Upload & analyze").click()
    expect(page.get_by_text("Status map")).to_be_visible()
    url = page.url
    page.get_by_role("button", name="Errors only").click()
    expect(page.locator("#smrow-1")).to_be_visible()
    page.get_by_label("Filter by host").select_option("web")
    expect(page.locator("#smrow-1")).to_have_count(0)
    expect(page.locator("#smrow-3")).to_be_visible()
    page.get_by_role("button", name="First failure").click()
    expect(page.get_by_text("Failure detail")).to_be_visible()
    expect(page.get_by_text(re.compile("check DNS"))).to_be_visible()
    page.get_by_role("button", name="Close", exact=True).click()
    page.get_by_role("button", name="Errors only").click()
    page.get_by_role("button", name="Hide skipped").click()
    expect(page.locator("#smrow-2")).to_have_count(0)
    page.get_by_placeholder("Filter tasks…").fill("missing")
    page.get_by_role("button", name="Clear filters").click()
    expect(page.locator("#smrow-2")).to_be_visible()
    page.get_by_role("button", name="Show 3 skipped tasks").click()
    expect(page.locator("#smrow-6")).to_be_visible()
    page.get_by_role("button", name="Back", exact=True).click()
    link = page.get_by_role("link", name="Open first failure for Triage demo")
    expect(link).to_be_visible()
    link.click()
    expect(page.get_by_text(re.compile("disk full"))).to_be_visible()
    page.get_by_label("Add a comment").fill("draft on probe")
    page.get_by_role("button", name="Next failure").click()
    expect(page.get_by_text(re.compile("check DNS"))).to_be_visible()
    expect(page.get_by_label("Add a comment")).to_have_value("")
    # Following a shared task link from a fresh session must survive sign-in.
    visitor = page.context.browser.new_page()
    try:
        visitor.goto(page.url)
        visitor.get_by_label("Email").fill("admin@example.com")
        visitor.get_by_label("Password", exact=True).fill("sup3r-s3cret-admin")
        visitor.get_by_role("button", name="Sign in").click()
        expect(visitor.get_by_text(re.compile("check DNS"))).to_be_visible()
    finally:
        visitor.close()
    page.get_by_role("button", name="Previous failure").click()
    expect(page.locator("#smrow-1")).to_have_attribute("aria-pressed", "true")
    page.get_by_role("button", name="Back", exact=True).click()
    page.get_by_role("button", name="Table", exact=True).click()
    link.click()
    expect(page.get_by_text("Failure detail")).to_be_visible()

    page.route("**/tasks", lambda route: route.fulfill(status=503, body="Unavailable"), times=1)
    page.goto(url + "?task=6")
    page.get_by_role("button", name="Retry tasks").click(timeout=5000)
    expect(page.locator("#smrow-6")).to_have_attribute("aria-pressed", "true")
    page.route("**/tasks/1", lambda route: route.fulfill(status=503, body="Unavailable"), times=1)
    page.set_viewport_size({"width": 390, "height": 844})
    page.goto(url + "?task=1")
    page.get_by_role("button", name="Retry details").click(timeout=5000)
    expect(page.get_by_text(re.compile("disk full"))).to_be_in_viewport()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.get_by_role("button", name="Close", exact=True).click()
    page.once("dialog", lambda d: d.accept())
    page.get_by_role("button", name="Delete", exact=True).click()
    expect(page.get_by_role("heading", name="Job logs")).to_be_visible()
