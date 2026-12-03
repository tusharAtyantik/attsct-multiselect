CustomMultiSelect v1.1.0 - demo package
=======================================

A dependency-free, Select2-style multi-select. It upgrades any
<select multiple> element. No jQuery needed.

WHAT'S IN THIS ZIP
------------------
index.html                         Demo page (open it in a browser, no server needed)
assets/js/multiselect.js           Readable source
assets/js/multiselect.min.js       Minified build (use this in production)
assets/js/multiselect.min.js.map   Source map (keep next to the .min.js file)

QUICK START
-----------
1) Include the script:

   <script src="assets/js/multiselect.min.js"></script>

2) Write a normal multi-select. Options marked "selected" appear as
   pre-selected tags:

   <select name="things[]" id="things" multiple>
     <option value="1">Apple</option>
     <option value="2" selected>Banana</option>
   </select>

3) Turn it on, either way:

   A) No JavaScript: add a data attribute to the select

      <select name="things[]" multiple data-custom-multiselect
              data-placeholder="Search..."> ... </select>

   B) Manually:

      const widget = new CustomMultiSelect('#things', {
        placeholder: 'Search things...'
      });

OPTIONS
-------
placeholder     'Search...'               Text in the search box when empty
maxTagLength    180                       Max tag width in px before cutting off
closeOnSelect   false                     Close the list after each pick
noResultsText   'No matches found'        Message when search finds nothing
selectAllText   'Select all (filtered)'   Label of the select-all button
clearAllText    'Clear all'               Label of the clear button
formatOption    null                      (opt) => html for custom row labels.
                                          Escape any user text yourself.

METHODS
-------
widget.getValue()            Array of selected values, e.g. ['2', '3']
widget.setValue(['1','3'])   Select exactly these values
widget.setOptions([{id:'10', text:'Mango', selected:true}])
                             Replace the whole list (e.g. after an AJAX load)
widget.open() / widget.close()
widget.destroy()             Restore the original select

FORMS AND EVENTS
----------------
The original <select> stays in the page (hidden) and is kept in sync, so
the form submits exactly as before (in PHP, $_POST['things'] is the same
array). A normal "change" event fires on it whenever the selection
changes, so existing listeners keep working.

WORDPRESS
---------
Enqueue the script in the footer and initialise it in an inline script so
the order is guaranteed:

  add_action( 'admin_enqueue_scripts', function () {
    wp_enqueue_script( 'custom-multiselect',
      plugin_dir_url( __FILE__ ) . 'assets/js/multiselect.min.js',
      [], '1.1.0', true );
    wp_add_inline_script( 'custom-multiselect',
      "new CustomMultiSelect('#trending_product_ids');" );
  } );

Output saved values in your template with selected():

  <option value="<?php echo esc_attr( $id ); ?>"
    <?php selected( in_array( $id, $saved ) ); ?>>
    <?php echo esc_html( $name ); ?>
  </option>

GOOD TO KNOW
------------
- Run the script after the select exists in the DOM (footer, or inside
  DOMContentLoaded).
- Creating the widget twice on the same select returns the existing one.
- If another plugin already applies Select2 to the same select, disable
  that call so the two don't conflict.
- Styles are injected once by the script. Override the --cms-* CSS
  variables (colors, radius) in your own stylesheet to re-theme it.

License: MIT
