/**
 * Script for the "D3 Word Cloud Data (Text)" Transform data resource
 * (table: sys_ux_data_broker_transform, "Mutates server data" = false).
 *
 * The headline feature: tokenize a free-text field across records and count
 * word frequencies, turning e.g. incident short descriptions into a cloud.
 * `input` keys come from d3-wordcloud-data-text.properties.json. Returned value
 * is bound to the component's "Data * Words" property via
 *   @data.<data_resource_name>.output
 */
function transform(input) {
	return new global.D3WordData().fromText(input);
}
