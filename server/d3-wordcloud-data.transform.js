/**
 * Script for the "D3 Word Cloud Data" Transform data resource
 * (table: sys_ux_data_broker_transform, "Mutates server data" = false).
 *
 * Paste this into the data resource's Script field. `input` is an object whose
 * keys are the data resource's Properties (see d3-wordcloud-data.properties.json).
 * The returned value is bound in UI Builder via
 *   @data.<data_resource_name>.output
 * to the component's "Data * Words" property.
 *
 * Aggregates a field into one word per group (text = group label, value = the
 * aggregate). For the free-text frequency variant use the *-text transform.
 * All logic lives in the global D3WordData Script Include.
 */
function transform(input) {
	return new global.D3WordData().fromAggregate(input);
}
