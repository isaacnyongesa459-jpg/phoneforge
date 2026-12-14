const DEFAULT_COUNT = 10_000;
const MAX_COUNT = 100_000;
const MAX_INPUT_LENGTH = 64;

class ValidationError extends Error {
  constructor(message, field) {
    super(message);
    this.name = 'ValidationError';
    this.field = field;
  }
}

function validateStartNumber(value) {
  if (typeof value !== 'string') {
    throw new ValidationError('Enter a starting phone number.', 'startNumber');
  }

  const formatted = value.trim();
  if (!formatted) {
    throw new ValidationError('Enter a starting phone number.', 'startNumber');
  }
  if (formatted.length > MAX_INPUT_LENGTH) {
    throw new ValidationError(`Starting numbers must be ${MAX_INPUT_LENGTH} characters or fewer.`, 'startNumber');
  }
  if (!/^\+?[0-9](?:[0-9 .()\-]*[0-9])?$/.test(formatted)) {
    throw new ValidationError('Use digits with an optional +, spaces, parentheses, or hyphens.', 'startNumber');
  }
  if (!/\d/.test(formatted)) {
    throw new ValidationError('Enter at least one digit.', 'startNumber');
  }

  return formatted;
}

function validateCount(value) {
  const count = value === undefined || value === null || value === '' ? DEFAULT_COUNT : Number(value);
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_COUNT) {
    throw new ValidationError(`Quantity must be a whole number between 1 and ${MAX_COUNT.toLocaleString()}.`, 'count');
  }
  return count;
}

function getSequenceShape(formatted) {
  const groups = formatted.match(/\d+/g);
  const finalGroup = groups[groups.length - 1];
  const finalGroupOffset = formatted.length - finalGroup.length;
  const width = finalGroup.length;
  const base = BigInt(finalGroup);
  const maxForWidth = (10n ** BigInt(width)) - 1n;

  return { finalGroupOffset, width, base, maxForWidth };
}

function formatValue(formatted, shape, value) {
  const replacement = value.toString().padStart(shape.width, '0');
  return `${formatted.slice(0, shape.finalGroupOffset)}${replacement}${formatted.slice(shape.finalGroupOffset + shape.width)}`;
}

function createSequence(startValue, countValue) {
  const formatted = validateStartNumber(startValue);
  const count = validateCount(countValue);
  const shape = getSequenceShape(formatted);
  const finalValue = shape.base + BigInt(count - 1);

  if (finalValue > shape.maxForWidth) {
    throw new ValidationError('This batch would change the starting number format. Reduce the quantity or use a larger final number group.', 'count');
  }

  const numbers = new Array(count);
  for (let index = 0; index < count; index += 1) {
    numbers[index] = formatValue(formatted, shape, shape.base + BigInt(index));
  }

  return {
    start: numbers[0],
    end: numbers[numbers.length - 1],
    numbers,
    count,
    source: formatted,
  };
}

module.exports = {
  DEFAULT_COUNT,
  MAX_COUNT,
  ValidationError,
  createSequence,
  validateCount,
  validateStartNumber,
};
