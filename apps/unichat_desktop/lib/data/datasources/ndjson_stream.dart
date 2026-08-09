import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';

/// Decode a Dio [ResponseType.stream] body as UTF-8 NDJSON lines.
///
/// Each non-empty line is `jsonDecode`d into a [Map]. Non-map JSON values are
/// wrapped as `{'value': ...}`. Malformed lines throw [FormatException].
Stream<Map<String, dynamic>> decodeNdjsonStream(ResponseBody body) {
  final controller = StreamController<Map<String, dynamic>>();
  final buffer = StringBuffer();

  late final StreamSubscription<Uint8List> sub;
  sub = body.stream.listen(
    (chunk) {
      buffer.write(utf8.decode(chunk, allowMalformed: true));
      final text = buffer.toString();
      final parts = text.split('\n');
      // Keep incomplete trailing segment.
      buffer
        ..clear()
        ..write(parts.isEmpty ? '' : parts.last);

      for (var i = 0; i < parts.length - 1; i++) {
        final line = parts[i].trim();
        if (line.isEmpty) continue;
        try {
          final decoded = jsonDecode(line);
          if (decoded is Map<String, dynamic>) {
            controller.add(decoded);
          } else if (decoded is Map) {
            controller.add(Map<String, dynamic>.from(decoded));
          } else {
            controller.add({'value': decoded});
          }
        } catch (e, st) {
          controller.addError(
            FormatException('Invalid NDJSON line: $line ($e)'),
            st,
          );
        }
      }
    },
    onError: (Object e, StackTrace st) {
      controller.addError(e, st);
      controller.close();
    },
    onDone: () {
      final tail = buffer.toString().trim();
      if (tail.isNotEmpty) {
        try {
          final decoded = jsonDecode(tail);
          if (decoded is Map<String, dynamic>) {
            controller.add(decoded);
          } else if (decoded is Map) {
            controller.add(Map<String, dynamic>.from(decoded));
          } else {
            controller.add({'value': decoded});
          }
        } catch (e, st) {
          controller.addError(
            FormatException('Invalid NDJSON tail: $tail ($e)'),
            st,
          );
        }
      }
      controller.close();
    },
    cancelOnError: false,
  );

  controller.onCancel = () async {
    await sub.cancel();
  };

  return controller.stream;
}

/// POST [path] with JSON [body] and return an NDJSON event stream.
Stream<Map<String, dynamic>> postNdjson(
  Dio dio,
  String path, {
  Object? data,
  Map<String, dynamic>? queryParameters,
  Options? options,
  CancelToken? cancelToken,
}) async* {
  final response = await dio.post<ResponseBody>(
    path,
    data: data,
    queryParameters: queryParameters,
    cancelToken: cancelToken,
    options: (options ?? Options()).copyWith(
      responseType: ResponseType.stream,
      headers: {
        ...?options?.headers,
        Headers.acceptHeader: 'application/x-ndjson, application/json',
      },
    ),
  );

  final body = response.data;
  if (body == null) {
    return;
  }

  yield* decodeNdjsonStream(body);
}
