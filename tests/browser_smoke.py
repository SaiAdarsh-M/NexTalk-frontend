"""Browser smoke coverage against the built UI with synthetic authenticated API/socket fixtures."""
import json
import sys
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

ORIGIN = "http://127.0.0.1:4173"
TIME = "2026-12-30T12:00:00.000Z"

def message(mid, text, sender="alice", receiver="bob", **extra):
    return dict(id=mid,text=text,sender=sender,receiver=receiver,status="seen",time=TIME,**extra)

def check(browser, mobile, engine):
    opts = {"viewport": {"width":375 if mobile else 1280, "height":812 if mobile else 800}}
    if mobile:
        opts.update(has_touch=True, device_scale_factor=2)
        if engine != "firefox":
            opts["is_mobile"] = True
    context = browser.new_context(**opts)
    page = context.new_page()
    page.set_default_timeout(12000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    own = message("own","Original outgoing")
    parent = message("parent","Original incoming",sender="bob",receiver="alice")
    cursor = dict(time=TIME,id="own")
    socket = None
    requests = []
    def emit(event):
        assert socket is not None
        socket.send(json.dumps(event))
    def ws_handler(ws):
        nonlocal socket
        socket = ws
        def handle(raw):
            event=json.loads(raw)
            if event["type"] == "history_page":
                assert event["peer"]=="bob" and event["beforeId"]=="own"
                emit(dict(type="history_page",peer="bob",beforeTime=TIME,beforeId="own",before=None,
                          messages=[message("older","Older history")]))
        ws.on_message(handle)
        emit(dict(type="online_list",users=["alice","bob"]))
        emit(dict(type="chat_snapshot",users=["alice","bob"],messages=[own,parent],pagedHistory=True,messageActions=True,
                  conversations=[dict(peer="bob",unread=0,last=parent,before=cursor)]))
    page.route_web_socket("**/ws?history=paged", ws_handler)
    def http_handler(route):
        path=urlparse(route.request.url).path
        if path=="/auth/config":
            route.fulfill(json={"emailAvailable":False,"minPasswordLength":6,"pagedHistory":True})
        elif path=="/me":
            route.fulfill(json={"username":"alice","emailAvailable":False})
        elif path=="/setActiveChat":
            route.fulfill(status=204)
        elif path=="/send":
            body=route.request.post_data_json
            requests.append(body)
            assert body=={"receiver":"bob","text":"Browser reply","replyTo":"parent"}
            reply=message("reply","Browser reply",replyTo="parent",reply={"sender":"bob","text":parent["text"]})
            emit(dict(type="message",**reply))
            emit(dict(type="chat_summary",peer="bob",unread=0,last=reply))
            route.fulfill(status=201,json={"id":"reply"})
        elif path=="/messages/edit":
            body=route.request.post_data_json
            requests.append(body)
            assert body=={"id":"own","text":"Browser edited"}
            emit(dict(type="message_edited",id="own",text="Browser edited",editedAt=TIME))
            route.fulfill(status=204)
        else:
            route.continue_()
    page.route("**/*", http_handler)
    page.goto(ORIGIN)
    contact=page.get_by_role("button",name="Chat with bob",exact=True)
    expect(contact).to_be_visible()
    contact.click()
    expect(page.get_by_placeholder("Type a message")).to_be_visible()
    if mobile:
        expect(page.locator(".chat-contacts")).not_to_be_visible()
        expect(page.get_by_role("button",name="Back to contacts")).to_be_visible()
    else:
        expect(page.locator(".chat-contacts")).to_be_visible()
    # The history control is above the initial messages; Playwright scrolls it into view.
    page.get_by_role("button",name="Load older messages").click()
    expect(page.locator('[data-message-id="older"]')).to_contain_text("Older history")
    expect(page.get_by_role("button",name="Load older messages")).to_have_count(0)
    def menu(mid):
        row=page.locator(f'[data-message-id="{mid}"]')
        row.scroll_into_view_if_needed()
        row.get_by_role("button",name="Message options").click()
        actions=page.locator(".nt-message-menu")
        expect(actions).to_be_visible()
        box=actions.bounding_box()
        assert box["x"]>=0 and box["y"]>=0
        assert box["x"]+box["width"]<=opts["viewport"]["width"]+1
        assert box["y"]+box["height"]<=opts["viewport"]["height"]+1
    menu("parent")
    expect(page.get_by_role("button",name="Edit message")).to_have_count(0)
    page.get_by_role("button",name="Reply",exact=True).click()
    expect(page.get_by_text("Replying to bob")).to_be_visible()
    page.get_by_placeholder("Type a message").fill("Browser reply")
    page.get_by_role("button",name="Send message").click()
    expect(page.locator('[data-message-id="reply"] .nt-reply-quote')).to_contain_text("Original incoming")
    expect(page.get_by_placeholder("Type a message")).to_have_value("")
    menu("own")
    page.get_by_role("button",name="Edit message").click()
    dialog=page.get_by_role("dialog",name="Edit message")
    expect(dialog).to_be_visible()
    dialog.get_by_role("textbox",name="Edited message").fill("Browser edited")
    dialog.get_by_role("button",name="Save changes").click()
    expect(dialog).not_to_be_visible()
    expect(page.locator('[data-message-id="own"]')).to_contain_text("Browser edited")
    expect(page.locator('[data-message-id="own"]')).to_contain_text("Edited")
    assert len(requests)==2
    emit(dict(type="delete",id="parent"))
    expect(page.locator('[data-message-id="reply"] .nt-reply-quote')).to_contain_text("Original message unavailable")
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
    if mobile:
        page.get_by_role("button",name="Back to contacts").click()
        expect(contact).to_be_visible()
    assert not errors, errors
    print(f"PASS {engine} {'mobile 375x812' if mobile else 'desktop 1280x800'} {browser.version}",flush=True)
    context.close()

with sync_playwright() as p:
    engines=sys.argv[1:] or ["chromium","firefox","webkit"]
    for engine in engines:
        browser=getattr(p,engine).launch()
        try:
            check(browser,False,engine)
            check(browser,True,engine)
        finally:
            browser.close()
