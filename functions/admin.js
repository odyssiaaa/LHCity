/** Authorized short route for the Admin CMS; middleware performs the access check first. */
export async function onRequestGet() { return Response.redirect('/admin.html', 302); }
