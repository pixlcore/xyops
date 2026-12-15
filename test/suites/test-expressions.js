// xyOps Expression Helper Tests
// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

const assert = require('node:assert/strict');
const jexl = require('jexl');
const Util = require('../../lib/util.js');

// Evaluate expressions using the helpers registered during server startup.
// This exercises the public JEXL syntax as well as the helper implementations.
exports.tests = [
	
	async function test_expression_total_numbers(test) {
		// Include zero, negative and fractional values in the numeric array.
		assert.equal(jexl.evalSync('total([10, 20, 30])'), 60, 'total of positive numbers');
		assert.equal(jexl.evalSync('total([-10, 0, 2.5])'), -7.5, 'total of mixed numeric values');
	},
	
	async function test_expression_total_objects(test) {
		// Other numeric properties should not contribute to the selected total.
		var context = {
			items: [
				{ amount: -10, other: 100 },
				{ amount: 0, other: 200 },
				{ amount: 2.5, other: 300 }
			]
		};
		
		assert.equal(jexl.evalSync("total(items, 'amount')", context), -7.5, 'total of selected object sub-key');
	},
	
	async function test_expression_total_dot_path(test) {
		// Traverse multiple levels and ignore unrelated values along the path.
		var context = {
			items: [
				{ stats: { memory: { bytes: -10 }, bytes: 100 } },
				{ stats: { memory: { bytes: 0 }, bytes: 200 } },
				{ stats: { memory: { bytes: 2.5 }, bytes: 300 } }
			]
		};
		
		assert.equal(jexl.evalSync("total(items, 'stats.memory.bytes')", context), -7.5, 'total of nested numeric values');
	},
	
	async function test_expression_total_empty(test) {
		// An empty array has a total of zero with numbers, keys or dot paths.
		assert.equal(jexl.evalSync('total([])'), 0, 'total of empty numeric array');
		assert.equal(jexl.evalSync("total([], 'amount')"), 0, 'total of empty object array');
		assert.equal(jexl.evalSync("total([], 'stats.memory.bytes')"), 0, 'total of empty array with dot path');
	},
	
	async function test_expression_average_numbers(test) {
		// Verify the arithmetic mean retains fractional results and counts zeros.
		assert.equal(jexl.evalSync('average([10, 20, 30])'), 20, 'average of positive numbers');
		assert.equal(jexl.evalSync('average([1, 2])'), 1.5, 'fractional average of integers');
		assert.equal(jexl.evalSync('average([-10, 0, 2.5])'), -2.5, 'average of mixed numeric values');
	},
	
	async function test_expression_average_objects(test) {
		// Average only the selected property, including objects with a zero value.
		var context = {
			items: [
				{ amount: -10, other: 100 },
				{ amount: 0, other: 200 },
				{ amount: 2.5, other: 300 }
			]
		};
		
		assert.equal(jexl.evalSync("average(items, 'amount')", context), -2.5, 'average of selected object sub-key');
	},
	
	async function test_expression_average_dot_path(test) {
		// Include a nested zero value in the count used to calculate the mean.
		var context = {
			items: [
				{ stats: { memory: { bytes: -10 }, bytes: 100 } },
				{ stats: { memory: { bytes: 0 }, bytes: 200 } },
				{ stats: { memory: { bytes: 2.5 }, bytes: 300 } }
			]
		};
		
		assert.equal(jexl.evalSync("average(items, 'stats.memory.bytes')", context), -2.5, 'average of nested numeric values');
	},
	
	async function test_expression_average_empty(test) {
		// Empty arrays return zero rather than dividing by zero.
		assert.equal(jexl.evalSync('average([])'), 0, 'average of empty numeric array');
		assert.equal(jexl.evalSync("average([], 'amount')"), 0, 'average of empty object array');
		assert.equal(jexl.evalSync("average([], 'stats.memory.bytes')"), 0, 'average of empty array with dot path');
	},
	
	async function test_expression_find_key(test) {
		// Preserve plain-key substring matching and return the matching objects.
		var context = {
			items: [
				{ name: 'daily backup' },
				{ name: 'other' },
				{ name: 'backup weekly' }
			]
		};
		
		assert.deepEqual(jexl.evalSync("find(items, 'name', 'backup')", context), [context.items[0], context.items[2]], 'find all matching objects by plain key');
		assert.deepEqual(jexl.evalSync("find(items, 'name', 'missing')", context), [], 'find returns empty array without matches');
	},
	
	async function test_expression_find_dot_path(test) {
		// Match nested names, rather than the unrelated top-level name property.
		var context = {
			items: [
				{ name: 'other', details: { name: 'daily backup' }, stats: { size: -10 } },
				{ name: 'backup', details: { name: 'other' }, stats: { size: 100 } },
				{ name: 'other', details: { name: 'backup weekly' }, stats: { size: 2.5 } }
			]
		};
		
		assert.deepEqual(jexl.evalSync("find(items, 'details.name', 'backup')", context), [context.items[0], context.items[2]], 'find all matching objects by dot path');
		assert.deepEqual(jexl.evalSync("find(items, 'details.name', 'missing')", context), [], 'nested find returns empty array without matches');
		assert.deepEqual(jexl.evalSync("find([], 'details.name', 'backup')"), [], 'nested find accepts empty array');
		
		// Use the matching objects directly in aggregations with nested values.
		assert.equal(jexl.evalSync("total(find(items, 'details.name', 'backup'), 'stats.size')", context), -7.5, 'total of nested values in matching objects');
		assert.equal(jexl.evalSync("average(find(items, 'details.name', 'backup'), 'stats.size')", context), -3.75, 'average of nested values in matching objects');
	},
	
	async function test_expression_array_method_overrides(test) {
		// Input arrays may shadow built-in methods with functions, junk or getters.
		// None of these properties should even be read by the expression helpers.
		var context = {
			items: [10, 20, 30],
			records: [{ name: 'daily backup' }, { name: 'other' }]
		};
		
		Object.defineProperty(context.items, 'forEach', {
			get() { throw new Error('Input forEach getter was accessed'); }
		});
		context.items.slice = null;
		context.items.includes = function() { throw new Error('Input includes method was called'); };
		Object.defineProperty(context.records, 'filter', {
			get() { throw new Error('Input filter getter was accessed'); }
		});
		
		assert.equal(jexl.evalSync('total(items)', context), 60, 'total ignores input forEach getter');
		assert.equal(jexl.evalSync('average(items)', context), 20, 'average ignores input forEach getter');
		assert.deepEqual(jexl.evalSync('slice(items, 1, 3)', context), [20, 30], 'slice ignores non-callable input method');
		assert.equal(jexl.evalSync('includes(items, 20)', context), true, 'includes ignores input method override');
		assert.equal(jexl.evalSync('includes(items, 40)', context), false, 'includes still checks array contents');
		assert.deepEqual(jexl.evalSync("find(records, 'name', 'backup')", context), [context.records[0]], 'find ignores input filter getter');
	},
	
	async function test_expression_invalid_collections(test) {
		// Built-in array methods accept some array-like objects, but our helpers
		// should retain their existing fallbacks for unsupported input types.
		var invalid = [undefined, null, false, 42, { 0: 'backup', length: 1 }];
		invalid.forEach( function(value) {
			var context = { value };
			assert.equal(jexl.evalSync('total(value)', context), 0, 'total rejects non-array');
			assert.equal(jexl.evalSync('average(value)', context), 0, 'average rejects non-array');
			assert.equal(jexl.evalSync("find(value, 'name', 'backup')", context), false, 'find rejects non-array');
			assert.deepEqual(jexl.evalSync('slice(value, 0, 1)', context), [], 'slice rejects non-array');
			assert.equal(jexl.evalSync("includes(value, 'backup')", context), false, 'includes rejects unsupported type');
		} );
		
		assert.deepEqual(jexl.evalSync("slice('backup', 0, 1)"), [], 'slice remains array-only');
	},
	
	async function test_expression_string_methods(test) {
		// Preserve substring matching, numeric string coercion and null guards.
		assert.equal(jexl.evalSync("includes('daily backup', 'backup')"), true, 'includes matches string substring');
		assert.equal(jexl.evalSync("includes('daily backup', 'missing')"), false, 'includes rejects missing substring');
		assert.equal(jexl.evalSync("includes('', '')"), true, 'empty string includes empty substring');
		assert.equal(jexl.evalSync("includes([], '')"), false, 'empty array has no matching element');
		assert.equal(jexl.evalSync("match('daily backup', '^daily')"), true, 'match accepts regex pattern string');
		assert.equal(jexl.evalSync("match('daily backup', '^weekly')"), false, 'match rejects nonmatching pattern');
		assert.equal(jexl.evalSync("match(123, '^12')"), true, 'match still coerces numbers to strings');
		assert.equal(jexl.evalSync("match(value, '.*')", { value: null }), false, 'match rejects null');
		assert.equal(jexl.evalSync("match(value, '.*')", {}), false, 'match rejects undefined');
	},
	
	async function test_message_sub_can_limit_expansion_to_one_pass(test) {
		const util = new Util();
		const data = {
			text: 'XY_NO_EXP {{ secrets.TOKEN }}',
			job: { id: 'job1', params: { TARGET: '{{ secrets.TOKEN }}' } },
			secrets: { TOKEN: 'SENTINEL' }
		};
		
		// Existing callers can still expand a nested macro.  A marker inserted
		// during the first pass stops the recursive path before the next pass.
		assert.equal( util.messageSub('{{ first }}', { first: '{{ second }}', second: 'nested' }), 'nested' );
		assert.equal( util.messageSub('{{text}}', data), '{{text}}' );
		assert.equal( util.messageSub('XY_NO_EXP {{ secrets.TOKEN }}', data), 'XY_NO_EXP {{ secrets.TOKEN }}' );
		
		// A saved template may use secrets directly.  In one-pass mode, text and
		// job data inserted by that template remain literal.
		assert.equal( util.messageSub('Bearer {{ secrets.TOKEN }}', data, '', null, true), 'Bearer SENTINEL' );
		assert.equal( util.messageSub('{{text}}', data, '', null, true), data.text );
		assert.equal( util.messageSub('{{ job.params.TARGET }}', data, '', null, true), data.job.params.TARGET );
		
		// A marker hidden in a JEXL expression can disappear on evaluation.
		// The early text call skips it, and the hook call must not evaluate it.
		const action_text = "{{ true ? secrets.TOKEN : 'XY_NO_EXP' }}";
		assert.equal( util.messageSub(action_text, { job: data.job }, 'N/A', null, true), action_text );
		assert.equal( util.messageSub('{{text}}', { ...data, text: action_text }, '', null, true), action_text );
	}
	
];
