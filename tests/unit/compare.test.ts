import assert from 'node:assert/strict'
import { test } from 'node:test'
import { asQuestion, isQuestion, sameReading } from '../../src/lib/compare.ts'

test('readings that differ only in spelling are the same', () => {
  assert.ok(sameReading('My name is David. What is your name?', "My name is David. What's your name?"))
  assert.ok(sameReading("I'd like a coffee, please.", 'I would like a coffee please'))
  assert.ok(sameReading('See you at 3 o’clock.', "See you at three o'clock."))
  assert.ok(sameReading("I can't come.", 'I cannot come.'))
  assert.ok(sameReading("I won't go.", 'I will not go.'))
})

test('readings that mean something else are different', () => {
  assert.ok(!sameReading("I'm allergic to patience.", "I'm allergic to peanuts."))
  assert.ok(!sameReading('My name is Ravidx.', "My name is David. What's your name?"))
  assert.ok(!sameReading("I have an appointment at two o'clock.", "I have an appointment at 3 o'clock."))
  assert.ok(!sameReading('This seat is free.', 'This seat is free?'))
  assert.ok(!sameReading('I can come.', "I can't come."))
  assert.ok(!sameReading('It costs 15 dollars.', 'It costs 50 dollars.'))
})

test('a statement can become a question', () => {
  assert.equal(asQuestion('This seat is free.'), 'This seat is free?')
  assert.equal(asQuestion('Hello. You are ready'), 'Hello. You are ready?')
  assert.ok(isQuestion('Is it free? '))
  assert.ok(!isQuestion('Is it free? Thank you.'))
})
