export function hasQuestionText(question) {
  return /[\p{L}\p{N}]/u.test(question)
}
