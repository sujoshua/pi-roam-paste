# Draft and sent message

The unfolded words are ordinary text in the field. A reload brings them back from the draft, and Send commits them as the message, exactly as typed.

## Sub-features

- `draft-reload` after a reload the field shows the unfolded words and the draft holds them.
- `send-unfolded` Send puts the unfolded text, with what was typed after it, into the conversation and into the session's store; the draft is cleared and the agent answers.
- `send-mixed` after a reload with two folded blocks, pressing the first, typing into it and sending produces one message with the edited first text followed directly by the second text.

## How to get to it (user POV)

- Press a pasted block, type, then reload the page. The text is still in the field.
- Press a pasted block, type, then press Send. The message in the conversation reads as typed.

## Driving it with the browser tier

Preconditions:

- `npm run test:browser -- --doctor` reports `ready`.
- Nothing else: each case opens its own empty session with the plugin in.

- **Reload.** Run `npm run test:browser -- --case draft-reload`. The case pastes 300 lines, presses the chip, and reloads the page. Observed: the draft is `[<the text>]`; no chip is in the field; the field's text starts with `line 1`; screenshot `1-reloaded.png`.
- **Send.** Run `npm run test:browser -- --case send-unfolded`. The case pastes 300 lines, presses the chip, types ` tail`, and clicks Send. Observed: the reader's message in the conversation is `<the text> tail`; the input entry in the session's store says the same; the draft is empty; the field has no chip; screenshot `1-sent.png`.
- **The agent answers.** The same case waits for the answer. Observed: the answer `ok` is in the conversation.
- **One of two edited.** Run `npm run test:browser -- --case send-mixed`. The case pastes two distinct eleven-line texts, reloads while both are chips, presses the first, types `x` and clicks Send. Observed: both chips keep their ids after the reload; the second keeps its id and text after the first unfolds; the conversation shows `<first>x<second>` and the session's store holds the same text; the draft is empty and no chip remains; screenshot `1-sent.png`.
- **Proof.** Each case writes `$PI_ROAM_VERIFY_DIR/cases/<id>-<look>.json`. The `sent` step holds the lengths of the shown and the stored message; the assertion compares the texts themselves.

## Gotchas

- A chip that was not pressed is sent as its text too. Adjacent blocks send with no inserted separator, so the edited first text is followed directly by the second. That is the composer's own behavior; [The composer around a paste](./composer-unchanged.md) proves it with the plugin on and off.
- The store is read as the reader, over a client of their own. The server's own principal reads no conversation.
- The stored entry holds a sender block and the mentions' expansions around what was said. The case compares what was said, by position, as the transcript does.
- A message row in the page is clamped and shows `Show more` for a long text. The case reads the row's paragraph, which holds the whole text.
