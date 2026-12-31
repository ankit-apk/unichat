# Skill A/B evals

`promptfooconfig.yaml` runs the same tasks against two prompt variants.

1. Edit **one** skill or instruction.
2. Put the old text in `baseline` and the new text in `candidate`.
3. Set a provider key (`OPENAI_API_KEY` or change `providers`).
4. `npm run eval:skills`
5. Keep the candidate only if the judge prefers it.

This config does not store secrets. CI skips the eval when no key is present.
