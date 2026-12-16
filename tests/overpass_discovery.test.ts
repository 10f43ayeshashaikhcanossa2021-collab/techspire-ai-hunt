import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OverpassProvider,
  resolveOsmTagFilters,
  resolveOverpassMirrors,
} from '../src/lib/providers/OverpassProvider';

test('resolveOsmTagFilters maps singular, plural, compound, and synonyms accurately', () => {
  // Restaurants & Food
  const restaurantTags = resolveOsmTagFilters('Restaurants');
  assert.ok(restaurantTags.some(([k, v]) => k === 'amenity' && v === 'restaurant'));
  assert.ok(restaurantTags.some(([k, v]) => k === 'amenity' && v === 'cafe'));

  const compoundRestaurant = resolveOsmTagFilters('Restaurant & Cafe');
  assert.ok(compoundRestaurant.some(([k, v]) => k === 'amenity' && v === 'restaurant'));

  // Dentists
  const dentistPlural = resolveOsmTagFilters('Dentists');
  assert.ok(dentistPlural.some(([k, v]) => k === 'amenity' && v === 'dentist'));

  // Legal
  const lawyers = resolveOsmTagFilters('Lawyers');
  assert.ok(lawyers.some(([k, v]) => k === 'office' && v === 'lawyer'));

  // Hotels
  const hotels = resolveOsmTagFilters('Hotels');
  assert.ok(hotels.some(([k, v]) => k === 'tourism' && v === 'hotel'));

  // Gyms & Fitness
  const gyms = resolveOsmTagFilters('Gyms');
  assert.ok(gyms.some(([k, v]) => k === 'leisure' && v === 'fitness_centre'));

  // Unknown unmapped category throws descriptive error
  assert.throws(
    () => resolveOsmTagFilters('XYZ_unmapped_token_category'),
    /Unsupported category/
  );
});

test('resolveOverpassMirrors selects geographically closest mirrors for Asia, NA, and Europe', () => {
  // Mumbai, India (18.9°N, 72.8°E) -> Asia mirror
  const mumbaiMirrors = resolveOverpassMirrors([18.89, 72.77, 19.26, 72.98]);
  assert.equal(mumbaiMirrors[0], 'https://ovp.dresel.systems/api-as/interpreter');

  // Austin, TX, USA (30.2°N, -97.7°W) -> North America mirror
  const austinMirrors = resolveOverpassMirrors([30.1, -97.9, 30.4, -97.6]);
  assert.equal(austinMirrors[0], 'https://ovp.dresel.systems/api-na/interpreter');

  // London, UK (51.5°N, -0.1°W) -> Europe mirror
  const londonMirrors = resolveOverpassMirrors([51.4, -0.2, 51.6, 0.1]);
  assert.equal(londonMirrors[0], 'https://ovp.dresel.systems/api/interpreter');
});

test('OverpassProvider executes real live discovery for Mumbai Restaurants', async () => {
  const provider = new OverpassProvider();
  const result = await provider.discover({
    location: 'Mumbai, Maharashtra, India',
    category: 'Restaurants',
    maxRecords: 10,
  });

  assert.equal(result.providerName, 'OpenStreetMap / Overpass API');
  assert.ok(result.metadata.resolvedArea?.toLowerCase().includes('mumbai'));
  assert.ok(result.records.length > 0, 'Expected to discover at least 1 restaurant in Mumbai');
  assert.ok(result.records.length <= 10);

  const first = result.records[0];
  assert.ok(first.business_name.length > 0);
  assert.equal(first.category, 'Restaurants');
  assert.ok(first.source_url?.includes('openstreetmap.org'));
  assert.ok(first.source_identifier?.startsWith('node/') || first.source_identifier?.startsWith('way/'));
  assert.ok(first.country.includes('India'));
});
