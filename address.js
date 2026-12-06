const { geocodeAddress, approximateLocation } = require('./maps');

// Address rules shared by checkout and the My Account page.
// We only deliver in downtown San Jose, so the city has to be San Jose,
// the state has to be CA, and the ZIP code has to be one of these.
const DOWNTOWN_ZIPS = ['95110', '95112', '95113', '95116', '95192'];

// Letters (accents are fine), numbers, spaces, and the punctuation addresses use.
// This also keeps HTML out of the pages that show addresses to employees.
const ADDRESS_TEXT = /^[\p{L}\d ,.#'\/-]+$/u;

// SJSU has its own ZIP code, 95192, but its buildings sit inside 95112, and that's the
// one Google gives back for them. Both are right for an SJSU address.
const ZIPS_INSIDE = { '95192': '95112' };

// Street words people write both the long and short way, so "1 Washington Square"
// matches Google's "1 Washington Sq" and "N First St" matches "North 1st Street"
const SAME_WORDS = {
  street: 'st', avenue: 'ave', boulevard: 'blvd', drive: 'dr', road: 'rd', lane: 'ln',
  court: 'ct', place: 'pl', square: 'sq', parkway: 'pkwy', highway: 'hwy', terrace: 'ter',
  circle: 'cir', plaza: 'plz', alley: 'aly', expressway: 'expy', saint: 'st', north: 'n', south: 's', east: 'e', west: 'w',
  first: '1st', second: '2nd', third: '3rd', fourth: '4th', fifth: '5th', sixth: '6th',
  seventh: '7th', eighth: '8th', ninth: '9th', tenth: '10th', eleventh: '11th', twelfth: '12th'
};
const DIRECTIONS = ['n', 's', 'e', 'w'];

function clean(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function streetWords(street) {
  return street.toLowerCase().replace(/[.,#]/g, ' ').split(/\s+/).filter(Boolean)
    .map((word) => SAME_WORDS[word] || word);
}

function numberMatches(typedNumber, foundNumber) {
  const typedDigits = String(typedNumber || '').match(/^\d*/)[0];
  if (!typedDigits) {
    return false;
  }
  const range = /^(\d+)\s*-\s*(\d+)$/.exec(String(foundNumber || '').trim());
  if (range) {
    const n = Number(typedDigits);
    return n >= Number(range[1]) && n <= Number(range[2]);
  }
  const foundDigits = String(foundNumber || '').match(/^\d*/)[0];
  return typedDigits === foundDigits;
}

// Google always gives back its closest match, so this checks that the address it found
// is the one the customer typed. It gives back what's wrong, or null when it matches.
// found has the house number, street, city, and ZIP code Google found.
function addressMismatch(parts, found) {
  if (found.partialMatch || !found.number || !found.street) {
    return 'We couldn\'t find that street address. Please check the house number and street name.';
  }

  // Strip a trailing unit/suite typed inside the street box before comparing route names
  const streetOnly = parts.street.replace(
    /,?\s*(?:#\s*\S+.*|\b(?:apt|apartment|suite|ste|unit|bldg|building|fl|floor|rm|room)\b\.?\s+\S+.*)$/i,
    ''
  );
  const typed = streetWords(streetOnly);
  const typedNumber = typed.shift();
  const foundWords = streetWords(found.street);
  const name = (words) => words.filter((word) => !DIRECTIONS.includes(word)).join(' ');
  // A direction the customer typed (like the E in E Santa Clara St) has to match,
  // but leaving it off is fine since Google fills it in
  const directionsMatch = typed.filter((word) => DIRECTIONS.includes(word))
    .every((word) => foundWords.includes(word));

  if (!numberMatches(typedNumber, found.number) || name(typed) !== name(foundWords) || !directionsMatch) {
    return `We couldn't find ${parts.street} in San Jose. The closest match is ${found.number} ${found.street}, so please check the house number and street name.`;
  }
  if (!found.city || found.city.toLowerCase() !== 'san jose') {
    return 'That address isn\'t in San Jose. Please check the street name.';
  }
  if (!found.zip) {
    return 'We couldn\'t verify the ZIP code for that address. Please check the street address and ZIP code.';
  }
  if (found.zip !== parts.zip && ZIPS_INSIDE[parts.zip] !== found.zip) {
    return `That address is in ZIP code ${found.zip}, not ${parts.zip}. Please fix the ZIP code.`;
  }
  return null;
}

// Checks the address boxes someone filled in. If something is wrong, this gives back
// the status code and error to send. If it's fine, it gives back the cleaned up parts,
// the whole address on one line for the order, and its map location.
async function checkAddress(input) {
  const fields = input || {};
  const parts = {
    street: clean(fields.street),
    unit: clean(fields.unit),
    city: clean(fields.city),
    state: clean(fields.state).toUpperCase(),
    zip: clean(fields.zip)
  };

  if (!parts.street) {
    return { status: 400, error: 'Please enter your street address.' };
  }
  if (parts.street.length > 150 || parts.unit.length > 50) {
    return { status: 400, error: 'That address is too long.' };
  }
  if (!ADDRESS_TEXT.test(parts.street) || (parts.unit && !ADDRESS_TEXT.test(parts.unit))) {
    return { status: 400, error: 'Please only use letters, numbers, spaces, and basic punctuation in the address.' };
  }
  // A robot needs a house number to stop at, and a real one never starts with 0,
  // so an address like 0923 Washington Square is a typo
  const houseNumber = /^(\d+)[a-z]?(?:\s+(.*))?$/i.exec(parts.street);
  if (!houseNumber) {
    return { status: 400, error: 'Please start the street address with the house number, like 1 Washington Square.' };
  }
  if (houseNumber[1].startsWith('0')) {
    return { status: 400, error: 'Please check the house number. House numbers don\'t start with 0.' };
  }
  if (!houseNumber[2] || !/\p{L}/u.test(houseNumber[2])) {
    return { status: 400, error: 'Please include both a house number and a street name, like 1 Washington Square.' };
  }
  if (!/^\d{5}$/.test(parts.zip)) {
    return { status: 400, error: 'Please enter a 5 digit ZIP code.' };
  }
  if (parts.city.toLowerCase() !== 'san jose' || parts.state !== 'CA' || !DOWNTOWN_ZIPS.includes(parts.zip)) {
    return {
      status: 422,
      error: `Sorry, we only deliver in downtown San Jose, CA (ZIP codes ${DOWNTOWN_ZIPS.join(', ')}).`
    };
  }
  parts.city = 'San Jose';

  // The database keeps the whole address on one line
  const unitText = parts.unit ? `, ${parts.unit}` : '';
  const address = `${parts.street}${unitText}, San Jose, CA ${parts.zip}`;

  try {
    const coords = await geocodeAddress(address);
    // Without a Google key there's no real address to compare with, so this only runs with one
    if (coords.found) {
      const problem = addressMismatch(parts, coords.found);
      if (problem) {
        return { status: 422, error: problem };
      }
    }
    return { parts, address, lat: coords.lat, lng: coords.lng };
  } catch (err) {
    return { status: err.status || 422, error: err.message || 'Could not verify address location.' };
  }
}

// Splits a saved address line back into the boxes on the page. Every line is
// built the same way above (street, unit, San Jose, CA zip), so it comes apart cleanly.
function splitAddress(line) {
  if (!line) {
    return null;
  }
  const match = /^(.*), San Jose, CA (\d{5})$/.exec(line);
  if (!match) {
    // Not in our usual format, so put it all in the street box to be fixed
    return { street: line, unit: '', city: 'San Jose', state: 'CA', zip: '' };
  }
  const [street, ...unit] = match[1].split(', ');
  return { street, unit: unit.join(', '), city: 'San Jose', state: 'CA', zip: match[2] };
}

module.exports = { checkAddress, splitAddress, addressMismatch };
