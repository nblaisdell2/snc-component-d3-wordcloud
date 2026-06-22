/**
 * Sanity test for the D3WordData Script Include.
 * Run in System Definition -> Scripts - Background (Global scope) AFTER creating
 * the D3WordData Script Include. It logs the `words` JSON so you can confirm the
 * shape before wiring it into the page. Adjust the cfg objects to your data.
 */
(function () {
	var api = new global.D3WordData();

	gs.info('--- fromAggregate: incidents by category (count) ---');
	gs.info(JSON.stringify(api.fromAggregate({
		table: 'incident',
		field: 'category',
		metric: 'count',
		useDisplayValue: true,
		maxWords: 40
	}), null, 2));

	gs.info('--- fromText: tokenize short_description into word frequencies ---');
	gs.info(JSON.stringify(api.fromText({
		table: 'incident',
		textField: 'short_description',
		minLength: 3,
		minCount: 2,
		maxWords: 60,
		caseInsensitive: true,
		stopWords: 'incident,issue,error'
	}), null, 2));

	gs.info('--- fromRows: reshape plain objects ---');
	var rows = [
		{ term: 'network', hits: 12 },
		{ term: 'vpn', hits: 8 },
		{ term: 'network', hits: 5 },
		{ term: 'login', hits: 9 }
	];
	gs.info(JSON.stringify(api.fromRows(rows, {
		textField: 'term', valueField: 'hits', metric: 'sum', maxWords: 50
	}), null, 2));
})();
