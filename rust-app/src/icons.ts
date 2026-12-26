const paths = {
 folder:"M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18",
 download:"M12 3v12m-5-5 5 5 5-5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4",
 install:"M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5",
 search:"M16 16l5 5 M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0",
 refresh:"M20 5v5h-5 M4 19v-5h5 M20 10a8 8 0 0 0-15-2 M4 14a8 8 0 0 0 15 2",
 shield:"M12 2l8 3v6q0 7-8 11-8-4-8-11V5z M8 11l3 3 5-5",
 settings:"M3 7h4m4 0h10M3 17h10m4 0h4M7 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0M13 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0",
 info:"M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 11v5 M12 7.5v.3",
 external:"M14 4h6v6 M20 4L10 14 M10 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-5",
 trash:"M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
 play:"M6 4l14 8-14 8z", close:"M6 6l12 12M6 18L18 6",
 terminal:"M4 5h16v14H4zM8 9l3 3-3 3m5 0h3",
 lock:"M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3",
 grid:"M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
 list:"M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11",
 check:"M4 12l5 5L20 6", arrow:"M5 12h14m-6-6 6 6-6 6"
};
export type IconName=keyof typeof paths;
export function glyph(name:IconName) {
 const ns="http://www.w3.org/2000/svg";
 const svg=document.createElementNS(ns,"svg");
 for(const [key,value] of Object.entries({viewBox:"0 0 24 24",width:"18",height:"18",fill:"none",stroke:"currentColor","stroke-width":"1.7","stroke-linecap":"round","stroke-linejoin":"round","aria-hidden":"true"}))svg.setAttribute(key,value);
 const path=document.createElementNS(ns,"path");path.setAttribute("d",paths[name]);svg.append(path);return svg;
}
