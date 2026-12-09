import { useState, useCallback, useRef } from 'react';
import { getInitialImageDimensions, getPathMinimumScale } from './imageSizing';

const DEFAULT_OFFSET = { x: 0, y: 0 };

const moveElementToFront = (elements, elementId) => {
	const index = elements.findIndex((element) => element.id === elementId);
	if (index === -1 || index === elements.length - 1) return elements;
	return [...elements.slice(0, index), ...elements.slice(index + 1), elements[index]];
};

const getElementMinimumScale = (element) => {
	if (element?.type !== 'image' || !element.path?.steps?.length) return 0.2;

	return getPathMinimumScale(element.width, element.height);
};

const useElementOperations = (elements, setElements, selectedId, setSelectedId, connections, setConnections, viewportZoom = 1, viewportOffset = DEFAULT_OFFSET) => {
	const [isDragging, setIsDragging] = useState(false);
	const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
	const [isScaling, setIsScaling] = useState(false);
	const scaleRef = useRef(null);

	// Add a new text element
	const addTextElement = useCallback(
		(x, y) => {
			// Fix: Use the provided x and y instead of hardcoded values
			const newText = {
				id: Date.now().toString(),
				type: 'text',
				content: 'Double click to edit',
				x: x || window.innerWidth / 2, // Default to center if not provided
				y: y || window.innerHeight / 2, // Default to center if not provided
				rotation: 0,
				scale: 1,
				fontSize: 16,
				color: 'black',
				width: 100,
				height: 50,
			};

			setElements((prev) => [...prev, newText]);
			setSelectedId(newText.id);
			return newText.id;
		},
		[setElements, setSelectedId],
	);

	// Add a new image element
	const addImageElement = useCallback(
		(file, x, y) => {
			if (!file || !file.type.startsWith('image/')) return;

			const reader = new FileReader();
			reader.onload = (event) => {
				const { maxWidth, maxHeight } = getInitialImageDimensions();
				const newImage = {
					id: Date.now().toString(),
					type: 'image',
					content: event.target.result,
					x,
					y,
					rotation: 0,
					scale: 1,
					width: maxWidth,
					height: maxHeight,
					fitToImage: true,
				};

				setElements((prev) => [...prev, newImage]);
			};

			reader.readAsDataURL(file);
		},
		[setElements],
	);

	// Update an element's properties
	const updateElement = useCallback(
		(updatedElement) => {
			setElements((prev) =>
				moveElementToFront(
					prev.map((el) => (el.id === updatedElement.id ? updatedElement : el)),
					updatedElement.id,
				),
			);

			// Force a re-render of connections
			setConnections((prev) => [...prev]);
		},
		[setElements, setConnections],
	);

	// Update element dimensions
	const updateElementSize = useCallback(
		(id, width, height) => {
			setElements((prev) => prev.map((el) => (el.id === id ? { ...el, width, height } : el)));

			// Force a re-render of connections
			setConnections((prev) => [...prev]);
		},
		[setElements, setConnections],
	);

	// Delete an element
	const deleteElement = useCallback(
		(id) => {
			// Deselect if currently selected
			if (selectedId === id) {
				setSelectedId(null);
			}

			// Remove connections involving this element
			setConnections((prev) => prev.filter((conn) => conn.startId !== id && conn.endId !== id));

			// Remove the element
			setElements((prev) => prev.filter((el) => el.id !== id));
		},
		[selectedId, setSelectedId, setConnections, setElements],
	);

	// Start scaling an element
	const handleScaleStart = useCallback(
		(elementId, scaleInfo, event) => {
			event.preventDefault();
			event.stopPropagation();
			window.getSelection()?.removeAllRanges();

			const element = elements.find((el) => el.id === elementId);

			setIsScaling(true);
			scaleRef.current = {
				elementId,
				corner: scaleInfo.corner,
				// CSS scaling uses the element's unscaled center as its transform origin.
				centerX: element ? element.x + (element.width || 0) / 2 : scaleInfo.centerX,
				centerY: element ? element.y + (element.height || 0) / 2 : scaleInfo.centerY,
				initialScale: element ? element.scale || 1 : scaleInfo.initialScale,
				// Include the existing element scale in the starting corner distance.
				initialWidth: element ? (element.width || 0) * (element.scale || 1) : scaleInfo.initialWidth,
				initialHeight: element ? (element.height || 0) * (element.scale || 1) : scaleInfo.initialHeight,
				canvasLeft: scaleInfo.canvasLeft || 0,
				canvasTop: scaleInfo.canvasTop || 0,
			};
		},
		[elements],
	);

	// Handle mouse down for dragging
	const handleMouseDown = useCallback(
		(e, canvasRef) => {
			if (!canvasRef.current) return;
			if (e.target?.closest?.('textarea, input, [contenteditable="true"]')) return;

			if (e.target === canvasRef.current) {
				// Clicked on empty canvas - deselect current element
				console.log('Clicked on canvas background from element hook, deselecting');
				setSelectedId(null);
				return;
			}

			// Find the clicked element through data attribute or by traversing parents
			let elementTarget = e.target;
			let elementId = null;

			// Check if clicked directly on an element or one of its children
			while (elementTarget && !elementId) {
				// Try to get element ID from data attribute
				const dataElementId = elementTarget.getAttribute('data-element-id');
				if (dataElementId) {
					elementId = dataElementId;
					break;
				}

				// Move up to parent
				elementTarget = elementTarget.parentElement;

				// Stop if we reach the canvas
				if (elementTarget === canvasRef.current) {
					break;
				}
			}

			// If we found an element ID, set it as selected and prepare for dragging
			if (elementId) {
				// only reset selection on a plain click, not shift+click
				// shift+click selection is handled by CanvasElement's onClick
				if (!e.shiftKey) {
					window.getSelection()?.removeAllRanges();
					setSelectedId(elementId);
					setElements((prev) => moveElementToFront(prev, elementId));
					if (!isScaling) {
						const rect = canvasRef.current.getBoundingClientRect();
						setIsDragging(true);
						setDragStart({
							x: e.clientX - rect.left,
							y: e.clientY - rect.top,
						});
					}
				}
			} else {
				// Clicked somewhere but not on an element
				console.log('Clicked outside any element, deselecting');
				setSelectedId(null);
			}
		},
		[isScaling, setSelectedId, setElements],
	);

	// Handle mouse move for dragging and scaling
	const handleMouseMove = useCallback(
		(e, canvasRef) => {
			if (!canvasRef.current) return;

			const rect = canvasRef.current.getBoundingClientRect();
			const x = e.clientX - rect.left;
			const y = e.clientY - rect.top;

			// Handle element dragging
			if (isDragging && selectedId) {
				setElements((prev) =>
					prev.map((el) =>
						el.id === selectedId
							? {
									...el,
									x: el.x + (x - dragStart.x) / viewportZoom,
									y: el.y + (y - dragStart.y) / viewportZoom,
								}
							: el,
					),
				);

				setDragStart({ x, y });
				setConnections((prev) => [...prev]); // Force connection redraw
			}
			// Handle element scaling
			else if (isScaling && scaleRef.current) {
				const {
					elementId,
					corner,
					centerX,
					centerY,
					initialScale,
					initialWidth,
					initialHeight,
					canvasLeft,
					canvasTop,
				} = scaleRef.current;

				const currentX = e.clientX;
				const currentY = e.clientY;

				// Convert cursor from screen space to world space before computing distance
				const worldX = (currentX - canvasLeft - viewportOffset.x) / viewportZoom;
				const worldY = (currentY - canvasTop - viewportOffset.y) / viewportZoom;
				const worldDx = worldX - centerX;
				const worldDy = worldY - centerY;
				const distance = Math.sqrt(worldDx * worldDx + worldDy * worldDy);

				// Calculate initial distance from center to corner
				const initialDx = corner.includes('e') ? initialWidth / 2 : -initialWidth / 2;
				const initialDy = corner.includes('s') ? initialHeight / 2 : -initialHeight / 2;
				const initialDistance = Math.sqrt(initialDx * initialDx + initialDy * initialDy);

				// Calculate scale factor
				const scaleFactor = distance / initialDistance;
				const newScale = initialScale * scaleFactor;

				// Update element scale with limits
				setElements((prev) =>
					prev.map((el) =>
						el.id === elementId
							? {
									...el,
									scale: Math.max(getElementMinimumScale(el), Math.min(5, newScale)),
								}
							: el,
					),
				);

				setConnections((prev) => [...prev]); // Force connection redraw
			}
		},
		[isDragging, isScaling, selectedId, dragStart, viewportZoom, viewportOffset, setElements, setConnections],
	);

	// Handle mouse up to end dragging or scaling
	const handleMouseUp = useCallback(() => {
		setIsDragging(false);
		setIsScaling(false);
		scaleRef.current = null;
	}, []);

	// Handle mouse wheel for scaling
	const handleWheel = useCallback(
		(e) => {
			if (!selectedId) return;
			if (e.ctrlKey) return; // let RenderCanvas handle viewport zoom; do not compete
			e.preventDefault();

			setElements((prev) =>
				prev.map((el) => {
					if (el.id === selectedId) {
						const scaleChange = e.deltaY > 0 ? 0.9 : 1.1;
						const newScale = el.scale * scaleChange;
						return {
							...el,
							scale: Math.max(getElementMinimumScale(el), Math.min(5, newScale)),
						};
					}
					return el;
				}),
			);

			setConnections((prev) => [...prev]); // Force connection redraw
		},
		[selectedId, setElements, setConnections],
	);

	return {
		// Element operations
		addTextElement,
		addImageElement,
		updateElement,
		updateElementSize,
		deleteElement,
		handleScaleStart,

		// Mouse event handlers
		handleElementMouseDown: handleMouseDown,
		handleElementMouseMove: handleMouseMove,
		handleElementMouseUp: handleMouseUp,
		handleElementWheel: handleWheel,

		// State
		isDragging,
		isScaling,
		scaleRef,
	};
};

export default useElementOperations;
